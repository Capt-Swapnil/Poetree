"""Social posts reuse publication ownership/policy safeguards without poem XP/indexing."""
import json
from datetime import datetime, timezone
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest.mock import patch
import runpy
import unittest

class PostTests(unittest.TestCase):
    def test_publish_uses_atomic_policy_guard_without_poem_xp_or_search_index(self):
        conditions = ModuleType("boto3.dynamodb.conditions"); conditions.Key = object
        errors = ModuleType("botocore.exceptions"); errors.ClientError = RuntimeError
        actions = []
        with patch.dict("sys.modules", {"boto3": ModuleType("boto3"), "boto3.dynamodb": ModuleType("boto3.dynamodb"), "boto3.dynamodb.conditions": conditions,
                                       "botocore": ModuleType("botocore"), "botocore.exceptions": errors}):
            api = runpy.run_path(str(Path(__file__).parents[1] / "aws/poems.py"), init_globals={
                "TypeSerializer": lambda: SimpleNamespace(serialize=lambda value: value), "valid_themes": lambda value: value,
                "messages": SimpleNamespace(name="messages"), "engagement": SimpleNamespace(name="engagement"),
                "transaction_client": SimpleNamespace(transact_write_items=lambda TransactItems: actions.extend(TransactItems)),
                "active_condition": lambda member, require_policy=False: {"ConditionCheck": {"policy": require_policy}},
                "search_document": lambda *args: self.fail("A social post must not enter poem search"),
            })
        result = api["poem_request"]({"requestContext": {"routeKey": "POST /poems"}, "body": json.dumps({
            "id": "11111111-1111-4111-8111-111111111111", "kind": "post", "title": "A public update", "body": "A few words from my writing desk.", "language": "English"})},
            SimpleNamespace(name="accounts", get_item=lambda **kw: {"Item": {"verifiedAt": "yes", "name": "Poet"}}),
            SimpleNamespace(name="poems"), lambda status, **data: {"status": status, **data}, {"sub": "member"})
        self.assertEqual(result["status"], 201)
        self.assertEqual(result["poem"]["kind"], "post")
        self.assertTrue(actions[-1]["ConditionCheck"]["policy"])
        self.assertFalse(any("Update" in action for action in actions))

if __name__ == "__main__": unittest.main()
