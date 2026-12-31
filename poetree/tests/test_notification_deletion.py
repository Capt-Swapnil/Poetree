"""Delayed stream events must not recreate notifications after account erasure."""
from datetime import datetime, timezone
from pathlib import Path
import runpy
from types import SimpleNamespace, ModuleType
import unittest
from unittest.mock import patch


class TransactionError(Exception):
    def __init__(self, reason):
        self.response = {"Error": {"Code": "TransactionCanceledException"}, "CancellationReasons": [{"Code": reason}]}


class NotificationDeletionTests(unittest.TestCase):
    def setUp(self):
        self.active = {"sender", "recipient"}
        self.saved = []
        self.failure = None
        module = ModuleType("boto3.dynamodb.types")
        module.TypeDeserializer = lambda: SimpleNamespace(deserialize=lambda value: value)
        def transact(TransactItems):
            for action in TransactItems:
                check = action.get("ConditionCheck")
                if check and check["Key"]["id"] not in self.active:
                    raise TransactionError("ConditionalCheckFailed")
            if self.failure:
                raise TransactionError(self.failure)
            self.saved.append(TransactItems[-1]["Put"]["Item"])
        with patch.dict("sys.modules", {"boto3": ModuleType("boto3"), "boto3.dynamodb": ModuleType("boto3.dynamodb"), "boto3.dynamodb.types": module}):
            self.api = runpy.run_path(str(Path(__file__).parents[1] / "aws" / "notifications.py"), init_globals={
                "datetime": datetime, "timezone": timezone, "ClientError": TransactionError,
                "table": SimpleNamespace(get_item=lambda **kw: {"Item": {"name": "Poet"}}),
                "notifications": SimpleNamespace(name="notifications"),
                "transaction_client": SimpleNamespace(transact_write_items=transact),
                "typed_values": lambda values: values,
                "active_condition": lambda member: {"ConditionCheck": {"Key": {"id": member}}},
            })

    def deliver(self):
        return self.api["notification_stream"]({"Records": [{"eventID": "event", "eventName": "INSERT", "dynamodb": {
            "ApproximateCreationDateTime": 1000, "NewImage": {"thread": "d.sender.recipient", "entry": "M#one", "authorId": "sender"}}}]}, None)

    def test_active_accounts_receive_notifications(self):
        self.deliver()
        self.assertEqual([row["recipient"] for row in self.saved], ["recipient"])

    def test_classic_engagement_does_not_notify_a_historical_author(self):
        self.api["notification_stream"].__globals__["poems"] = SimpleNamespace(get_item=lambda **kw: {"Item": {"kind": "classic", "authorId": "poetree-classics"}})
        self.api["notification_stream"]({"Records": [{"eventID": "classic-like", "eventName": "INSERT", "dynamodb": {
            "ApproximateCreationDateTime": 1000, "NewImage": {"poemId": "classic", "entry": "L#sender"}}}]}, None)
        self.assertEqual(self.saved, [])

    def test_deleted_sender_does_not_recreate_notifications(self):
        self.active.remove("sender")
        self.deliver()
        self.assertEqual(self.saved, [])

    def test_deleted_recipient_does_not_recreate_notifications(self):
        self.active.remove("recipient")
        self.deliver()
        self.assertEqual(self.saved, [])

    def test_duplicate_delivery_preserves_existing_read_state(self):
        self.failure = "ConditionalCheckFailed"
        self.deliver()
        self.assertEqual(self.saved, [])

    def test_transient_transaction_failure_is_retried_by_stream(self):
        self.failure = "TransactionConflict"
        with self.assertRaises(TransactionError):
            self.deliver()


if __name__ == "__main__":
    unittest.main()
