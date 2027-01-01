"""Local canonical-message unread, acknowledgement, avatar and room-role checks."""
import copy
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
from types import SimpleNamespace
import unittest
from unittest.mock import patch

ROOT = Path(__file__).parents[1] / "aws"
GROUP = "11111111-1111-4111-8111-111111111111"

class Condition:
    def __init__(self, match): self.match = match
    def __and__(self, other): return Condition(lambda row: self.match(row) and other.match(row))

class Key:
    def __init__(self, name): self.name = name
    def eq(self, value): return Condition(lambda row: row.get(self.name) == value)
    def begins_with(self, value): return Condition(lambda row: row.get(self.name, "").startswith(value))
    def between(self, low, high): return Condition(lambda row: low <= row.get(self.name, "") <= high)

class Conflict(Exception):
    def __init__(self, index, length):
        self.response = {"Error": {"Code": "TransactionCanceledException"}, "CancellationReasons": [
            {"Code": "ConditionalCheckFailed" if i == index else "None"} for i in range(length)]}

class Store:
    name = "messages"
    def __init__(self): self.rows = {}; self.queries = 0
    def get_item(self, Key, **kwargs): return {"Item": copy.deepcopy(self.rows.get((Key["thread"], Key["entry"]), {}))}
    def query(self, **options):
        self.queries += 1
        rows = sorted((copy.deepcopy(row) for row in self.rows.values() if options["KeyConditionExpression"].match(row)), key=lambda row: row["entry"], reverse=not options.get("ScanIndexForward", True))
        if options.get("ExclusiveStartKey"):
            key = options["ExclusiveStartKey"]["entry"]
            rows = [row for row in rows if row["entry"] > key] if options.get("ScanIndexForward", True) else [row for row in rows if row["entry"] < key]
        page = rows[:min(2, options.get("Limit", 2))]
        return {"Items": page, **({"LastEvaluatedKey": {k: page[-1][k] for k in ("thread", "entry")}} if len(rows) > len(page) else {})}

class ChatTests(unittest.TestCase):
    def setUp(self):
        self.store = Store(); self.transactions = []; self.fail_guard = False
        self.people = {who: {"id": who, "verifiedAt": "yes", "name": who, "photo": "data:image/jpeg;base64,photo"} for who in ("reader", "mira", "ren", "owner")}
        self.groups = {GROUP: {"thread": "g." + GROUP, "entry": "META", "owner": "reader", "name": "Circle", "members": {"reader", "mira"}, "version": 1}}
        self.rooms = {}
        self.blocked = set()
        self.ns = {"json": json, "re": re, "os": os, "datetime": datetime, "timezone": timezone, "Key": Key,
            "messages": self.store, "table": SimpleNamespace(name="accounts", get_item=lambda Key, **kw: {"Item": copy.deepcopy(self.people.get(Key["id"], {}))}),
            "database": SimpleNamespace(batch_get_item=lambda **kw: {"Responses": {"accounts": [copy.deepcopy(self.people[key["id"]]) for key in kw["RequestItems"]["accounts"]["Keys"] if key["id"] in self.people]}}),
            "ledger": SimpleNamespace(name="ledger"), "typed_values": lambda values: values,
            "TypeSerializer": lambda: SimpleNamespace(serialize=lambda value: value), "ClientError": Conflict,
            "POEM_ID": re.compile(r"[a-f0-9-]{36}"), "DATE": re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z"),
            "contact_blocked": lambda member, author: author in self.blocked,
            "group_item": lambda key: copy.deepcopy(self.groups.get(key)), "public_room": lambda key: copy.deepcopy(self.rooms.get(key)),
            "active_condition": lambda member, **kwargs: {"ConditionCheck": {"TableName": "accounts", "Key": {"id": member}}},
            "recipient_condition": lambda member, *args, **kwargs: {"ConditionCheck": {"TableName": "accounts", "Key": {"id": member}}},
            "social_pair": lambda a, b: ({"memberId": a, "entry": b}, None, None),
            "privacy_settings": lambda profile: {"privateImages": True}, "contact_permission": lambda *args: True,
            "membership": lambda *args: {"active": False},
            "transaction_client": SimpleNamespace(transact_write_items=self.transact)}
        for source in ("unread.py", "room-moderation.py", "chat.py"):
            exec(compile((ROOT / source).read_text(encoding="utf-8"), source, "exec"), self.ns)
    def transact(self, TransactItems):
        self.transactions.append(copy.deepcopy(TransactItems))
        rows = copy.deepcopy(self.store.rows)
        for i, action in enumerate(TransactItems):
            operation, value = next(iter(action.items()))
            if operation == "ConditionCheck":
                if self.fail_guard: raise Conflict(i, len(TransactItems))
                if value["TableName"] == "accounts" and not self.people.get(value["Key"]["id"], {}).get("verifiedAt"): raise Conflict(i, len(TransactItems))
                continue
            item = value.get("Item", value.get("Key")); key = (item["thread"], item["entry"])
            current = rows.get(key, {})
            if operation == "Put":
                if "attribute_not_exists" in value.get("ConditionExpression", "") and current: raise Conflict(i, len(TransactItems))
                rows[key] = copy.deepcopy(item)
            elif operation == "Delete":
                rows.pop(key, None)
            elif operation == "Update":
                values = value["ExpressionAttributeValues"]
                if ":next" in values:
                    if int(current.get("sequence", 0)) != values[":previous"]: raise Conflict(i, len(TransactItems))
                    rows[key] = {**item, "sequence": values[":next"]}
                elif ":through" in values:
                    if current.get("through", 0) > values[":through"]: raise Conflict(i, len(TransactItems))
                    rows[key] = {**item, "through": values[":through"], "readThread": values[":thread"]}
                elif ":hidden" in values:
                    if not current or (":before" in values and bool(current.get("hidden")) != values[":before"]) or (":message" in values and current.get("messageId") != values[":message"]): raise Conflict(i, len(TransactItems))
                    rows[key]["hidden"] = values[":hidden"]
                    if ":authority" in values: rows[key]["hiddenAuthority"] = values[":authority"]
        self.store.rows = rows
    def row(self, thread, sequence, author="mira", **extra):
        uid = f"{sequence:08x}-0000-4000-8000-000000000000"
        row = {"thread": thread, "entry": "M#9" + str(sequence).zfill(19) + "#" + uid, "sequence": sequence,
               "id": uid, "authorId": author, "authorName": author, "body": "Hello", "createdAt": "2027-01-01T00:00:00.000Z", **extra}
        self.store.rows[(thread, row["entry"])] = row
        self.store.rows[(thread, "CHATSEQUENCE")] = {"thread": thread, "entry": "CHATSEQUENCE", "sequence": sequence}
        return row
    def call(self, route="GET /chat/{thread}", thread="d.mira.reader", member="reader", body=None, query=None):
        return self.ns["chat_request"]({"requestContext": {"routeKey": route}, "pathParameters": {"thread": thread},
            "queryStringParameters": query or {}, "body": json.dumps(body or {})}, member, lambda status, **data: {"status": status, **data})
    def count(self, thread="d.mira.reader", marker=None): return self.ns["chat_unread_count"](thread, "reader", self.people["reader"], marker)
    def test_exact_visible_incoming_count_across_pages_including_image_only(self):
        self.row("d.mira.reader", 1); self.row("d.mira.reader", 2, author="reader")
        self.row("d.mira.reader", 3, hidden=True); self.row("d.mira.reader", 4, body="", image="image")
        self.row("d.mira.reader", 5, author="ren"); self.people["reader"]["ignoredUsers"] = {"ren"}
        self.assertEqual(self.count(), 2); self.assertGreater(self.store.queries, 1)
        self.blocked.add("mira"); self.assertEqual(self.count(), 0)
    def test_snapshot_ack_does_not_clear_new_arrivals_and_other_account_is_independent(self):
        self.row("d.mira.reader", 1)
        page = self.call(); self.assertEqual(page["readThrough"], 1)
        self.assertNotIn(("U#reader", "READ#d.mira.reader"), self.store.rows)
        self.row("d.mira.reader", 2)
        result = self.call("PUT /chat/{thread}/read", body={"through": page["readThrough"]})
        self.assertEqual(result["unreadCount"], 1)
        marker = self.store.rows[("U#reader", "READ#d.mira.reader")]
        self.assertEqual(self.count(marker=marker), 1)
        self.assertNotIn("through", self.call(member="mira"))
        self.assertNotIn(("U#mira", "READ#d.mira.reader"), self.store.rows)
    def test_stale_ack_is_idempotent_and_cannot_rewind(self):
        self.row("d.mira.reader", 2)
        self.assertEqual(self.call("PUT /chat/{thread}/read", body={"through": 2})["unreadCount"], 0)
        self.assertEqual(self.call("PUT /chat/{thread}/read", body={"through": 1})["unreadCount"], 0)
        self.assertEqual(self.store.rows[("U#reader", "READ#d.mira.reader")]["through"], 2)
    def test_failed_guard_cannot_be_treated_as_successful_stale_ack(self):
        self.row("d.mira.reader", 2); self.call("PUT /chat/{thread}/read", body={"through": 2})
        self.fail_guard = True
        self.assertEqual(self.call("PUT /chat/{thread}/read", body={"through": 1})["status"], 409)
    def test_future_malformed_and_nonparticipant_marks_are_rejected(self):
        for through in (-1, 1, True, "0", None): self.assertEqual(self.call("PUT /chat/{thread}/read", body={"through": through})["status"], 400)
        self.assertEqual(self.call("PUT /chat/{thread}/read", thread="d.mira.ren", body={"through": 0})["status"], 403)
        self.groups[GROUP]["members"] = {"mira"}
        self.assertEqual(self.call("PUT /chat/{thread}/read", thread="g." + GROUP, body={"through": 0})["status"], 403)
    def test_summary_uses_joined_groups_and_visited_rooms_and_private_directories(self):
        self.row("d.mira.reader", 1); self.row("g." + GROUP, 1); self.row("r.cafe", 1); self.row("r.books", 1)
        rows = [{"poet": "mira", "conversation": "d.mira.reader"}, {"groupId": GROUP}, {"readThread": "r.cafe", "through": 0, "legacyRead": True}]
        result = self.ns["chat_unread_summary"]("reader", self.people["reader"], rows)
        self.assertEqual(result["unreadCount"], 3); self.assertNotIn("r.books", result["unreadCounts"])
        self.groups[GROUP]["closed"] = True; self.blocked.add("mira")
        self.assertEqual(self.ns["chat_unread_summary"]("reader", self.people["reader"], rows)["unreadCount"], 0)
    def test_old_timestamp_keys_and_new_sequence_keys_page_together(self):
        for n in range(1, 4): self.row("d.mira.reader", n)
        legacy = self.row("d.mira.reader", 0); self.store.rows.pop((legacy["thread"], legacy["entry"]))
        legacy.pop("sequence"); legacy["entry"] = "M#2026-12-31T00:00:00.000Z#" + legacy["id"]
        self.store.rows[(legacy["thread"], legacy["entry"])] = legacy
        self.assertEqual(self.count(), 3)
        first = self.call(); self.assertEqual(len(first["messages"]), 2)
        second = self.call(query={"cursor": first["cursor"]}); self.assertEqual(len(second["messages"]), 2)
        self.assertIsNone(second["readThrough"])
        self.assertEqual(self.call("PUT /chat/{thread}/read", body={"through": 0})["unreadCount"], 3)
    def test_send_retry_commits_one_message_and_one_sequence(self):
        uid = "55555555-5555-4555-8555-555555555555"
        data = {"id": uid, "body": "One real message", "createdAt": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")}
        self.assertEqual(self.call("POST /chat/{thread}", body=data)["status"], 201)
        self.assertEqual(self.call("POST /chat/{thread}", body=data)["status"], 200)
        self.assertEqual(self.ns["chat_sequence"]("d.mira.reader"), 1)
        self.assertEqual(len([row for row in self.store.rows.values() if row["entry"].startswith("M#")]), 1)
        self.assertEqual(self.ns["chat_unread_count"]("d.mira.reader", "mira", self.people["mira"]), 1)
        self.assertEqual(self.count(), 0)
    def test_author_photo_comes_from_current_verified_profile(self):
        self.row("d.mira.reader", 1)
        self.people["mira"]["photo"] = "new-photo"
        self.assertEqual(self.call()["authorPhotos"].get("mira", ""), "new-photo")
        self.people["mira"]["deleting"] = True
        self.assertEqual(self.call()["authorPhotos"].get("mira", ""), "")
    def test_official_room_role_uses_stable_id_not_display_name(self):
        with patch.dict(os.environ, {"OFFICIAL_ROOM_OWNER_ID": "owner"}):
            self.people["reader"]["name"] = "Captain Swapnil"
            self.assertFalse(self.call(thread="r.cafe")["canModerate"])
            self.assertTrue(self.call(thread="r.cafe", member="owner")["canModerate"])
            self.assertEqual(self.call("GET /chat/{thread}/moderation", thread="r.cafe")["status"], 403)
    def test_profile_batch_failure_is_retryable_and_does_not_mark_read(self):
        self.row("d.mira.reader", 1)
        self.ns["database"].batch_get_item = lambda **kw: {"UnprocessedKeys": {"accounts": {"Keys": [{"id": "mira"}]}}}
        self.assertEqual(self.call()["status"], 503)
        self.assertNotIn(("U#reader", "READ#d.mira.reader"), self.store.rows)

    def test_group_owner_is_moderator_and_only_owner_can_remove_members(self):
        self.store.rows[("g." + GROUP, "META")] = copy.deepcopy(self.groups[GROUP])
        self.store.rows[("U#mira", "G#" + GROUP)] = {"thread": "U#mira", "entry": "G#" + GROUP, "groupId": GROUP}
        exec(compile((ROOT / "groups.py").read_text(encoding="utf-8"), "groups.py", "exec"), self.ns)
        def group_call(member, payload=None, route="PUT /groups/{id}"):
            return self.ns["group_request"]({"requestContext": {"routeKey": route}, "pathParameters": {"id": GROUP}, "body": json.dumps(payload or {})}, member, lambda status, **data: {"status": status, **data})
        self.assertEqual(group_call("reader", route="GET /groups/{id}")["moderators"], ["reader"])
        self.assertEqual(group_call("mira", {"action": "remove", "poet": "reader"})["status"], 403)
        self.assertEqual(group_call("reader", {"action": "remove", "poet": "reader"})["status"], 400)
        self.assertEqual(group_call("reader", {"action": "remove", "poet": "mira"})["status"], 200)
        self.assertEqual(self.store.rows[("g." + GROUP, "META")]["members"], {"reader"})
        self.assertNotIn(("U#mira", "G#" + GROUP), self.store.rows)
        self.assertEqual(self.store.rows[("g." + GROUP, "MOD#MEMBER#2")]["targetMember"], "mira")

    def test_failed_moderation_transaction_cannot_hide_message_or_write_audit(self):
        thread = "g." + GROUP; row = self.row(thread, 1)
        self.fail_guard = True
        data = {"entry": row["entry"], "action": "hide", "note": "Review", "id": "66666666-6666-4666-8666-666666666666"}
        self.assertEqual(self.call("PUT /chat/{thread}/moderation", thread=thread, body=data)["status"], 409)
        self.assertFalse(self.store.rows[(thread, row["entry"])].get("hidden", False))
        self.assertFalse(any(key[1].startswith("MOD#") for key in self.store.rows))

    def test_owner_cannot_restore_or_relabel_site_hidden_content(self):
        thread = "g." + GROUP; row = self.row(thread, 1, hidden=True, hiddenAuthority="site")
        for action in ("hide", "restore"):
            data = {"entry": row["entry"], "action": action, "note": "Review", "id": "66666666-6666-4666-8666-666666666666"}
            self.assertEqual(self.call("PUT /chat/{thread}/moderation", thread=thread, body=data)["status"], 403)
        self.assertTrue(self.store.rows[(thread, row["entry"])]["hidden"])

    def test_group_owner_can_hide_restore_with_audit_and_attachment_access(self):
        thread = "g." + GROUP; row = self.row(thread, 1, image="photo")
        self.store.rows[(thread, "A#photo")] = {"thread": thread, "entry": "A#photo", "messageId": row["id"]}
        data = {"entry": row["entry"], "action": "hide", "note": "Group rules", "id": "66666666-6666-4666-8666-666666666666"}
        self.assertEqual(self.call("PUT /chat/{thread}/moderation", thread=thread, member="mira", body=data)["status"], 403)
        self.assertEqual(self.call("PUT /chat/{thread}/moderation", thread=thread, body=data)["status"], 200)
        self.assertTrue(self.store.rows[(thread, row["entry"])]["hidden"])
        self.assertTrue(self.store.rows[(thread, "A#photo")]["hidden"])
        self.assertEqual(self.call(thread=thread)["messages"], [])
        data.update(action="restore", id="77777777-7777-4777-8777-777777777777")
        self.assertEqual(self.call("PUT /chat/{thread}/moderation", thread=thread, body=data)["status"], 200)
        self.assertFalse(self.store.rows[(thread, "A#photo")]["hidden"])
        self.assertEqual(len([r for r in self.store.rows.values() if r["entry"].startswith("MOD#")]), 2)

if __name__ == "__main__": unittest.main()
