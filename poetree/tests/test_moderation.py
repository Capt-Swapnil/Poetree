"""Local tests for report validation and moderator authorization boundaries."""
from datetime import datetime, timezone
from pathlib import Path
import json
import re
import runpy
from types import SimpleNamespace
import unittest


class ModerationTests(unittest.TestCase):
    def setUp(self):
        self.profile = {"verifiedAt": "verified"}
        class Expression:
            def eq(self, value): return self
        self.api = runpy.run_path(str(Path(__file__).parents[1] / "aws" / "moderation.py"), init_globals={
            "datetime": datetime, "timezone": timezone, "json": json, "re": re,
            "POEM_ID": re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"),
            "_COMMENT_KEY": re.compile(r"C#\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z#[a-f0-9-]{36}"),
            "Key": lambda key: Expression(), "Attr": lambda key: Expression(),
            "table": SimpleNamespace(get_item=lambda **kw: {"Item": self.profile}),
            "TypeSerializer": lambda: SimpleNamespace(serialize=lambda value: value),
            "messages": object(), "engagement": object(), "poems": object(),
            "OFFICIAL_ROOMS": [("cafe", "Poetree Café")], "group_item": lambda id: {"members": {"owner"}},
            "public_room": lambda id: {"active": False},
        })
        self.id = "11111111-1111-4111-8111-111111111111"

    def request(self, route, payload=None, query=None):
        return self.api["moderation_request"]({"requestContext": {"routeKey": route}, "body": json.dumps(payload or {}),
            "queryStringParameters": query or {}, "pathParameters": {"id": self.id}}, "member",
            lambda status, **values: {"status": status, **values})

    def test_member_cannot_list_reports_or_view_private_evidence(self):
        for route in ("GET /admin/reports", "GET /admin/reports/{id}", "GET /admin/reports/{id}/image", "POST /admin/reports/{id}"):
            self.assertEqual(self.request(route)["status"], 403)

    def test_string_role_does_not_grant_privileges(self):
        self.profile["moderator"] = "true"
        self.assertEqual(self.request("GET /admin/reports")["status"], 403)

    def test_unverified_account_cannot_report(self):
        self.profile = {}
        self.assertEqual(self.request("POST /reports")["status"], 409)

    def test_report_request_requires_valid_id(self):
        self.assertEqual(self.request("POST /reports", {"id": "not-an-id"})["status"], 400)

    def test_report_rejects_unknown_reason_and_oversized_details(self):
        for reason, details in (("anything", ""), ("spam", "x" * 1001)):
            self.assertEqual(self.request("POST /reports", {"id": self.id, "reason": reason, "details": details})["status"], 400)

    def test_nonparticipant_cannot_report_private_messages(self):
        with self.assertRaises(PermissionError):
            self.api["moderation_target"]("message", {"thread": "d.alice.bob", "entry": "M#2026-12-26T00:00:00.000Z#" + self.id}, "eve")

    def test_group_invitation_does_not_grant_report_access(self):
        with self.assertRaises(PermissionError):
            self.api["moderation_target"]("message", {"thread": "g." + self.id, "entry": "M#2026-12-26T00:00:00.000Z#" + self.id}, "invitee")

    def test_sequenced_chat_messages_remain_reportable(self):
        _, key, _ = self.api["moderation_target"]("message", {"thread": "r.cafe", "entry": "M#9" + str(1).zfill(19) + "#" + self.id}, "member")
        self.assertEqual(key["thread"], "r.cafe")

    def test_arbitrary_message_partitions_cannot_be_reported(self):
        with self.assertRaises(PermissionError):
            self.api["moderation_target"]("message", {"thread": "REPORTS", "entry": "M#2026-12-26T00:00:00.000Z#" + self.id}, "member")

    def test_closed_public_room_cannot_be_reported_by_member(self):
        with self.assertRaises(PermissionError):
            self.api["moderation_target"]("message", {"thread": "p." + self.id, "entry": "M#2026-12-26T00:00:00.000Z#" + self.id}, "member")

    def test_invalid_queue_cursor_is_rejected(self):
        self.profile["moderator"] = True
        self.assertEqual(self.request("GET /admin/reports", query={"cursor": "malformed"})["status"], 400)


if __name__ == "__main__":
    unittest.main()
