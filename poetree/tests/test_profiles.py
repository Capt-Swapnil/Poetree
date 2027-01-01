"""Public profile pagination must bind cursors and recheck canonical visibility."""
from pathlib import Path
from types import SimpleNamespace
import base64
import binascii
import json
import re
import runpy
import unittest

PID = "11111111-1111-4111-8111-111111111111"
STAMP = "2026-12-31T10:00:00.000Z"


class ProfilesTests(unittest.TestCase):
    def setUp(self):
        class Expression:
            def eq(self, value): return self
        self.profile = {"verifiedAt": "yes", "country": "IN", "name": "Mira", "followerCount": 9}
        self.rows = [{"id": PID, "authorId": "mira", "chronology": STAMP + "#" + PID}]
        self.canonical = [{"id": PID, "authorId": "mira", "title": "A full poem", "language": "English", "createdAt": STAMP,
                           "body": "First line\nSecond line\nThird line\nFourth line\nLast line", "likeCount": 7, "commentCount": 3}]
        self.options = []
        self.unprocessed = False
        self.next_key = {"id": PID, "authorId": "mira", "chronology": STAMP + "#" + PID}
        def query(**kwargs):
            self.options.append(kwargs)
            return {"Items": self.rows, "LastEvaluatedKey": self.next_key}
        self.api = runpy.run_path(str(Path(__file__).parents[1] / "aws/profiles.py"), init_globals={
            "base64": base64, "binascii": binascii, "json": json, "re": re,
            "POEM_ID": re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"),
            "DATE": re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z"),
            "Key": lambda name: Expression(), "ClientError": RuntimeError,
            "table": SimpleNamespace(get_item=lambda **kw: {"Item": self.profile}),
            "poems": SimpleNamespace(name="poems", query=query),
            "database": SimpleNamespace(batch_get_item=lambda **kw: {"Responses": {"poems": self.canonical}, "UnprocessedKeys": {"poems": {}} if self.unprocessed else {}}),
            "engagement_counts": lambda item: {key: int(item.get(key, 0)) for key in ("likeCount", "commentCount")},
            "profile_style": lambda item: {"banner": "default", "layout": "default"},
            "progression": lambda item: {"level": 1, "xp": 0},
        })

    def call(self, cursor=None):
        return self.api["public_profile_request"]({"pathParameters": {"id": "mira"}, "queryStringParameters": {} if cursor is None else {"cursor": cursor}}, lambda status, **data: {"status": status, **data})

    def token(self, **changes):
        return base64.urlsafe_b64encode(json.dumps({**self.next_key, **changes}).encode()).decode()

    def test_public_page_has_full_poems_real_counts_country_and_cursor(self):
        result = self.call()
        self.assertEqual(result["status"], 200)
        self.assertEqual(result["country"], "IN")
        self.assertEqual(result["followerCount"], 9)
        self.assertTrue(result["poems"][0]["body"].endswith("Last line"))
        self.assertEqual(result["poems"][0]["likeCount"], 7)
        self.assertEqual(self.api["profile_cursor"](result["cursor"], "mira"), self.next_key)

    def test_valid_cursor_keeps_reverse_author_index_order(self):
        self.assertEqual(self.call(self.token())["status"], 200)
        self.assertEqual(self.options[0]["ExclusiveStartKey"], self.next_key)
        self.assertFalse(self.options[0]["ScanIndexForward"])

    def test_posts_are_returned_separately_without_being_labeled_poems(self):
        self.canonical[0]["kind"] = "post"
        result = self.call()
        self.assertEqual(result["poems"], [])
        self.assertEqual(result["posts"][0]["kind"], "post")
        self.assertEqual(result["posts"][0]["body"], self.canonical[0]["body"])

    def test_foreign_author_and_malformed_cursors_are_rejected_before_querying(self):
        for token in (self.token(authorId="other"), self.token(chronology="bad"), self.token(id="bad"), "not-base64", "x" * 601):
            self.assertEqual(self.call(token)["status"], 400)
        self.assertEqual(self.options, [])

    def test_hidden_missing_and_reassigned_poems_are_not_exposed_from_index(self):
        for rows in ([], [{**self.canonical[0], "hidden": True}], [{**self.canonical[0], "authorId": "other"}]):
            self.canonical = rows
            self.assertEqual(self.call()["poems"], [])

    def test_unprocessed_reads_fail_retriably_instead_of_claiming_empty_publications(self):
        self.unprocessed = True
        self.assertEqual(self.call()["status"], 503)

    def test_unverified_deleting_and_deleted_profiles_are_unavailable(self):
        for profile in ({}, {"verifiedAt": "yes", "deleting": True}, {"verifiedAt": "yes", "deleted": True}):
            self.profile = profile
            self.assertEqual(self.call()["status"], 404)
        self.assertEqual(self.options, [])


if __name__ == "__main__": unittest.main()
