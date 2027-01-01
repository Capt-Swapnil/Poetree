"""Transactional ownership, normalization and deleted-profile resolution."""
import json
from pathlib import Path
import re
import runpy
from types import SimpleNamespace
import unittest

class Conflict(Exception):
    response = {"Error": {"Code": "TransactionCanceledException"}}

class UsernameTests(unittest.TestCase):
    def setUp(self):
        self.accounts = {key: {"id": key, "verifiedAt": "yes"} for key in ("one", "two")}
        self.reservations = {}; self.actions = []
        def transact(TransactItems):
            self.actions.append(TransactItems)
            reservation = TransactItems[0]["Put"]["Item"]
            update = TransactItems[1]["Update"]
            owner = reservation["owner"]
            existing = self.reservations.get(reservation["entry"])
            expected = update.get("ExpressionAttributeValues", {}).get(":previous")
            if (existing and existing["owner"] != owner) or self.accounts[owner].get("username") != expected: raise Conflict()
            self.reservations[reservation["entry"]] = reservation
            self.accounts[owner]["username"] = reservation["entry"]
        self.api = runpy.run_path(str(Path(__file__).parents[1] / "aws/usernames.py"), init_globals={
            "re": re, "json": json, "typed_values": lambda x: x, "ClientError": Conflict,
            "table": SimpleNamespace(name="accounts", get_item=lambda Key, **kw: {"Item": self.accounts.get(Key["id"], {})}),
            "messages": SimpleNamespace(name="messages", get_item=lambda Key, **kw: {"Item": self.reservations.get(Key["entry"], {})}),
            "transaction_client": SimpleNamespace(transact_write_items=transact),
            "active_condition": lambda member: {"ConditionCheck": {"TableName": "accounts", "Key": {"id": member}, "ConditionExpression": "attribute_exists(verifiedAt) AND attribute_not_exists(deleting)"}},
            "search_document": lambda *args: {"thread": "SEARCH#POETS", "entry": args[1]["id"]},
            "policy_guard": lambda operation: operation,
            "public_profile_request": lambda event, reply: reply(200, id=event["pathParameters"]["id"]),
        })

    def claim(self, member, name):
        return self.api["claim_username"]({"body": json.dumps({"username": name})}, member,
            lambda status, **data: {"status": status, **data}, lambda: {"status": 200, **self.accounts[member]})

    def test_case_insensitive_collision_and_owner_retry_are_atomic(self):
        self.assertEqual(self.claim("one", "Mira_Words")["username"], "mira_words")
        self.assertEqual(self.claim("two", "MIRA_WORDS")["status"], 409)
        self.assertNotIn("username", self.accounts["two"])
        self.assertEqual(self.claim("one", "mira_words")["status"], 200)
        self.assertEqual(self.claim("one", "different_name")["status"], 200)
        self.assertIn("attribute_not_exists(#username)", self.actions[0][1]["Update"]["ConditionExpression"])

    def test_concurrent_rename_cannot_overwrite_another_change(self):
        self.claim("one", "mira_words")
        transact = self.api["claim_username"].__globals__["transaction_client"].transact_write_items
        def race(**kwargs):
            self.accounts["one"]["username"] = "another_change"
            return transact(**kwargs)
        self.api["claim_username"].__globals__["transaction_client"].transact_write_items = race
        self.assertEqual(self.claim("one", "stale_change")["status"], 409)
        self.assertNotIn("stale_change", self.reservations)
        self.assertEqual(self.accounts["one"]["username"], "another_change")

    def test_reserved_invalid_and_unverified_claims_do_not_write(self):
        for name in ("admin", "assets", "policies", "ab", "_bad", "bad_", "a" * 25, "name/path"):
            self.assertEqual(self.claim("one", name)["status"], 400)
        self.accounts["one"].pop("verifiedAt")
        self.assertEqual(self.claim("one", "valid_name")["status"], 409)
        self.assertEqual(self.actions, [])

    def test_renames_preserve_aliases_and_allow_return_to_own_alias(self):
        self.claim("one", "mira_words")
        self.assertEqual(self.claim("one", "mira_poetry")["status"], 200)
        self.assertIn("#username = :previous", self.actions[-1][1]["Update"]["ConditionExpression"])
        for name in ("mira_words", "mira_poetry"):
            result = self.api["username_profile"]({"pathParameters": {"username": name}}, lambda status, **data: {"status": status, **data})
            self.assertEqual(result, {"status": 200, "id": "one"})
            self.assertEqual(self.claim("two", name)["status"], 409)
        self.assertEqual(self.claim("one", "MIRA_WORDS")["username"], "mira_words")

    def test_lookup_only_resolves_current_owner_and_keeps_reservation_unrecyclable(self):
        self.claim("one", "mira_words")
        self.accounts["one"].pop("username")
        result = self.api["username_profile"]({"pathParameters": {"username": "mira_words"}}, lambda status, **data: {"status": status, **data})
        self.assertEqual(result["status"], 404)
        self.assertEqual(self.claim("two", "mira_words")["status"], 409)

if __name__ == "__main__": unittest.main()
