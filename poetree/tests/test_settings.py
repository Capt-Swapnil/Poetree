"""Settings validation, privacy defaults and deletion checkpoint invariants."""
import json
from pathlib import Path
import runpy
import unittest
from unittest.mock import patch


class SettingsTests(unittest.TestCase):
    def setUp(self):
        self.api = runpy.run_path(str(Path(__file__).parents[1] / "aws" / "settings.py"), init_globals={"json": json})

    def test_defaults_preserve_open_messaging_and_images(self):
        result = self.api["privacy_settings"]({})
        self.assertEqual(result, {"dmPolicy": "everyone", "privateImages": True, "groupInvites": "everyone", "privacyVersion": 0})

    def test_deletion_status_contains_no_profile_fields(self):
        for profile, status in (({}, "not-requested"), ({"deleting": True, "name": "Private"}, "processing"), ({"deleted": True}, "complete")):
            result = self.api["settings_request"]({"requestContext": {"routeKey": "GET /account/deletion"}},
                {"sub": "member"}, profile, lambda code, **values: values)
            self.assertEqual(result, {"status": status})

    def test_following_means_people_the_recipient_follows(self):
        recipient = {"verifiedAt": "yes", "dmPolicy": "following", "followingUsers": {"friend"}}
        self.assertTrue(self.api["contact_permission"]("friend", recipient, "dmPolicy"))
        self.assertFalse(self.api["contact_permission"]("stranger", recipient, "dmPolicy"))

    def test_deleting_accounts_cannot_receive_contact(self):
        self.assertFalse(self.api["contact_permission"]("friend", {"verifiedAt": "yes", "deleting": True}, "dmPolicy"))
        self.assertFalse(self.api["contact_permission"]("friend", {"verifiedAt": "yes", "deleted": True}, "groupInvites"))

    def test_nobody_policy_denies_new_contact(self):
        self.assertFalse(self.api["contact_permission"]("friend", {"verifiedAt": "yes", "dmPolicy": "nobody"}, "dmPolicy"))

    def test_recent_authentication_boundary_and_invalid_claims(self):
        with patch("time.time", return_value=1000):
            self.assertTrue(self.api["recent_auth"]({"auth_time": "700"}))
            self.assertFalse(self.api["recent_auth"]({"auth_time": "699"}))
            self.assertFalse(self.api["recent_auth"]({"auth_time": "future"}))
            self.assertFalse(self.api["recent_auth"]({"auth_time": "2000"}))

    def test_malformed_preferences_and_boolean_strings_are_rejected(self):
        for body in ({"dmPolicy": "bad"}, {"dmPolicy": "everyone", "privateImages": "false", "groupInvites": "everyone"}):
            result = self.api["settings_request"]({"requestContext": {"routeKey": "PUT /account/settings"}, "body": json.dumps(body)},
                {"sub": "member"}, {"verifiedAt": "yes"}, lambda status, **values: {"status": status})
            self.assertEqual(result["status"], 400)

    def test_deletion_requires_fresh_authentication(self):
        with patch("time.time", return_value=1000):
            result = self.api["settings_request"]({"requestContext": {"routeKey": "POST /account/delete"}, "body": '{"confirmation":"DELETE"}'},
                {"sub": "member", "auth_time": "1"}, {}, lambda status, **values: {"status": status})
            self.assertEqual(result["status"], 409)

    def test_deletion_requires_exact_confirmation(self):
        with patch("time.time", return_value=1000):
            result = self.api["settings_request"]({"requestContext": {"routeKey": "POST /account/delete"}, "body": '{"confirmation":"delete"}'},
                {"sub": "member", "auth_time": "990"}, {}, lambda status, **values: {"status": status})
            self.assertEqual(result["status"], 400)

    def test_checkpoint_keys_are_deterministic_and_bounded(self):
        api = runpy.run_path(str(Path(__file__).parents[1] / "aws" / "deletion.py"), init_globals={"json": json})
        first = api["deletion_job"]("member", "username", "messages", {"thread": "r.cafe", "entry": "M#key"})
        second = api["deletion_job"]("member", "username", "messages", {"entry": "M#key", "thread": "r.cafe"})
        self.assertEqual(first["entry"], second["entry"])
        self.assertLess(len(first["entry"]), 200)
        self.assertNotEqual(first["entry"], api["deletion_job"]("member", "username", "notifications")["entry"])


if __name__ == "__main__": unittest.main()
