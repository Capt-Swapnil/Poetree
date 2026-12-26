"""Local Premium permission checks, without AWS credentials or dependencies."""
from datetime import datetime, timezone
from pathlib import Path
import re
import runpy
from types import SimpleNamespace
import unittest
from unittest.mock import patch


class PremiumTests(unittest.TestCase):
    def setUp(self):
        self.profile = {"verifiedAt": "verified"}
        self.room = None
        self.api = runpy.run_path(str(Path(__file__).parents[1] / "aws" / "premium.py"), init_globals={
            "datetime": datetime, "timezone": timezone, "json": __import__("json"),
            "POEM_ID": re.compile(r"[0-9a-f-]{36}"),
            "TypeSerializer": lambda: SimpleNamespace(serialize=lambda value: value),
            "table": SimpleNamespace(get_item=lambda **kw: {"Item": self.profile}),
            "messages": SimpleNamespace(get_item=lambda **kw: {"Item": self.room} if self.room else {}),
        })

    def request(self, route, body=None, member="poet"):
        return self.api["premium_request"]({"requestContext": {"routeKey": route},
            "pathParameters": {"id": "a" * 36}, "body": __import__("json").dumps(body or {})}, member,
            lambda status, **values: {"status": status, **values})

    def test_free_account_has_no_premium_access(self):
        self.assertFalse(self.api["membership"](self.profile)["active"])

    def test_premium_ends_at_the_expiry_boundary(self):
        with patch("time.time", return_value=1000):
            self.assertFalse(self.api["membership"]({"premiumUntil": 1000})["active"])
            self.assertTrue(self.api["membership"]({"premiumUntil": 1001})["active"])

    def test_status_exposes_expiry_and_room_usage(self):
        data = self.api["membership"]({"premiumUntil": 1000, "publicRoomCount": 2})
        self.assertEqual(data["roomCount"], 2)
        self.assertEqual(data["roomLimit"], 3)
        self.assertEqual(data["expiresAt"], "1970-01-01T00:16:40+00:00")

    def test_client_payload_cannot_grant_room_access(self):
        data = self.request("POST /rooms", {"id": "a" * 36, "name": "A room", "premiumUntil": 9999999999})
        self.assertEqual(data["status"], 403)

    def test_country_verification_is_required(self):
        self.profile = {"premiumUntil": 9999999999}
        self.assertEqual(self.request("POST /rooms")["status"], 409)

    def test_another_poet_cannot_close_a_room(self):
        self.room = {"owner": "other", "active": True}
        self.assertEqual(self.request("PUT /rooms/{id}", {"action": "close"})["status"], 403)

    def test_closing_an_already_closed_room_is_safe_to_retry(self):
        self.room = {"owner": "poet", "active": False}
        self.assertTrue(self.request("PUT /rooms/{id}", {"action": "close"})["closed"])


if __name__ == "__main__":
    unittest.main()
