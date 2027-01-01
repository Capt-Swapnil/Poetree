"""Curated classics share atomic engagement, moderation visibility and erasure rules."""
from datetime import datetime, timezone
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest.mock import patch
import json
import re
import runpy
import unittest

ROOT = Path(__file__).parents[1]
PID = "dc6d295d-dbbd-40a0-9c57-0208717ab882"
CID = "11111111-1111-4111-8111-111111111111"


class Conflict(Exception):
    response = {"Error": {"Code": "TransactionCanceledException"}}


class ClassicEngagementTests(unittest.TestCase):
    def setUp(self):
        self.poem = {"id": PID, "kind": "classic", "authorId": "poetree-classics", "likeCount": 0, "commentCount": 0}
        self.profile = {"verifiedAt": "yes", "leaves": 0, "name": "Reader", "xp": 0}
        self.entries, self.writes = {}, []
        self.conflict_reward = False
        self.counts = lambda item: {key: int(item.get(key, 0)) for key in ("likeCount", "commentCount")}
        self.accounts = SimpleNamespace(name="accounts", get_item=lambda **kw: {"Item": self.profile})
        self.poems = SimpleNamespace(name="poems", get_item=lambda **kw: {"Item": self.poem})
        self.engagement = SimpleNamespace(name="engagement", get_item=lambda Key, **kw: {"Item": self.entries[Key["entry"]]} if Key["entry"] in self.entries else {})
        module = ModuleType("boto3.dynamodb.types")
        module.TypeSerializer = lambda: SimpleNamespace(serialize=lambda value: value)
        with patch.dict("sys.modules", {"boto3": ModuleType("boto3"), "boto3.dynamodb": ModuleType("boto3.dynamodb"), "boto3.dynamodb.types": module}):
            self.api = runpy.run_path(str(ROOT / "aws/engagement.py"), init_globals={
                "json": json, "re": re, "datetime": datetime, "timezone": timezone, "ClientError": Conflict,
                "POEM_ID": re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"),
                "engagement_counts": self.counts, "contact_blocked": lambda *args: self.fail("Classics have no member account to block"),
                "transaction_client": SimpleNamespace(transact_write_items=self.transact),
                "active_condition": lambda member, require_policy=False: {"ConditionCheck": {"TableName": "accounts", "policy": require_policy}},
                "policy_guard": lambda update: update.update(policy=True),
            })

    def transact(self, TransactItems):
        self.writes.append(TransactItems)
        if self.conflict_reward:
            self.conflict_reward = False
            self.entries["E#reader"] = {"poemId": PID, "entry": "E#reader"}
            self.profile.update(leaves=5, xp=10)
            raise Conflict()
        for action in TransactItems:
            if "Put" in action:
                row = action["Put"]["Item"]
                self.entries[row["entry"]] = row
            if "Delete" in action:
                self.entries.pop(action["Delete"]["Key"]["entry"], None)
            if "Update" in action:
                update = action["Update"]
                if update["TableName"] == "poems":
                    self.poem[update["ExpressionAttributeNames"]["#counter"]] += update["ExpressionAttributeValues"][":delta"]
                else:
                    self.assertTrue(update["policy"])
                    self.profile["leaves"] += 5
                    self.profile["xp"] += 10

    def call(self, route, body):
        return self.api["engage_request"]({"requestContext": {"routeKey": route}, "pathParameters": {"id": PID}, "body": json.dumps(body)}, self.accounts, self.poems, self.engagement,
            lambda status, **fields: {"status": status, **fields}, {"sub": "reader"})

    def comment(self, id=CID, body="The closing stanza stays with me."):
        return self.call("POST /poems/{id}/comments", {"id": id, "body": body})

    def test_like_is_idempotent_and_excluded_from_member_ranking(self):
        for liked, count in ((True, 1), (True, 1), (False, 0), (False, 0)):
            self.assertEqual(self.call("PUT /poems/{id}/like", {"liked": liked})["likeCount"], count)
        self.assertEqual(len(self.writes), 2)

    def test_first_comment_rewards_once_and_retry_never_duplicates(self):
        first = self.comment()
        self.assertEqual((first["status"], first["earned"], first["leaves"]), (201, 5, 5))
        retry = self.comment()
        self.assertEqual((retry["status"], retry["earned"], retry["commentCount"]), (200, 0, 1))
        second = self.comment("22222222-2222-4222-8222-222222222222", "A second thought about the imagery.")
        self.assertEqual((second["earned"], second["commentCount"], self.profile["xp"]), (0, 2, 10))
        self.assertTrue(self.writes[-1][-1]["ConditionCheck"]["policy"])

    def test_simultaneous_first_comments_cannot_double_reward(self):
        self.conflict_reward = True
        result = self.comment()
        self.assertEqual((result["earned"], self.profile["leaves"], self.profile["xp"]), (0, 5, 10))
        self.assertEqual(result["commentCount"], 1)

    def test_receipt_cannot_be_reused_for_different_text(self):
        self.comment()
        self.assertEqual(self.comment(body="Changed text")["status"], 409)

    def test_hidden_classic_rejects_engagement(self):
        self.poem["hidden"] = True
        self.assertEqual(self.comment()["status"], 404)
        self.assertEqual(self.writes, [])

    def test_social_post_comments_do_not_award_poem_rewards(self):
        self.poem["kind"] = "post"
        self.api["engage_request"].__globals__["contact_blocked"] = lambda *args: False
        result = self.comment()
        self.assertEqual((result["status"], result["earned"], self.profile["xp"], self.profile["leaves"]), (201, 0, 0, 0))
        self.assertNotIn("E#reader", self.entries)

    def test_unverified_reader_cannot_comment(self):
        self.profile.pop("verifiedAt")
        self.assertEqual(self.comment()["status"], 409)
        self.assertEqual(self.writes, [])

    def test_erasure_removes_classic_likes_without_ranking_entries(self):
        self.poem["likeCount"] = 2
        self.entries["L#reader"] = {"poemId": PID, "entry": "L#reader"}
        actions = []
        deletion = runpy.run_path(str(ROOT / "aws/deletion.py"), init_globals={
            "poems": self.poems, "engagement": self.engagement, "typed_values": lambda values: values,
            "transaction_client": SimpleNamespace(transact_write_items=lambda TransactItems: actions.extend(TransactItems)),
        })
        deletion["deletion_remove_engagement"]({"poemId": PID, "entry": "L#reader"}, "reader")
        self.assertEqual([next(iter(action)) for action in actions], ["Delete", "Update"])
        self.assertEqual(actions[1]["Update"]["ExpressionAttributeValues"][":minus"], -1)


class FullPoemFeedTests(unittest.TestCase):
    def feed(self, hidden=False):
        class Expression:
            def eq(self, value): return self
        conditions = ModuleType("boto3.dynamodb.conditions")
        conditions.Key = lambda name: Expression()
        errors = ModuleType("botocore.exceptions")
        errors.ClientError = Conflict
        modules = {"boto3": ModuleType("boto3"), "boto3.dynamodb": ModuleType("boto3.dynamodb"),
                   "boto3.dynamodb.conditions": conditions, "botocore": ModuleType("botocore"), "botocore.exceptions": errors}
        item = {"id": CID, "authorId": "poet", "authorName": "Poet", "title": "A full poem", "language": "English",
                "createdAt": "2026-12-31T00:00:00.000Z", "excerpt": "First line\nSecond line\nThird line\nFourth line"}
        body = item["excerpt"] + "\nThe last line must stay visible."
        canonical = {"id": CID, "body": body, "likeCount": 1, "commentCount": 2, "hidden": hidden}
        with patch.dict("sys.modules", modules):
            api = runpy.run_path(str(ROOT / "aws/poems.py"), init_globals={
                "database": SimpleNamespace(batch_get_item=lambda **kw: {"Responses": {"poems": [canonical]}}),
            })
        return api["poem_request"]({"requestContext": {"routeKey": "GET /poems"}}, None,
            SimpleNamespace(name="poems", query=lambda **kw: {"Items": [item]}), lambda status, **fields: {"status": status, **fields})

    def test_excerpt_only_index_is_hydrated_with_complete_canonical_body(self):
        result = self.feed()
        self.assertEqual(result["status"], 200)
        self.assertTrue(result["poems"][0]["body"].endswith("The last line must stay visible."))
        self.assertNotEqual(result["poems"][0]["body"], result["poems"][0]["excerpt"])

    def test_hidden_canonical_poem_is_not_exposed_from_a_stale_feed_index(self):
        self.assertEqual(self.feed(hidden=True)["poems"], [])


if __name__ == "__main__":
    unittest.main()
