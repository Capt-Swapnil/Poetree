"""Policy integrity, explicit acknowledgement, idempotency and route boundaries."""
import hashlib
import json
from pathlib import Path
from types import SimpleNamespace
from datetime import datetime, timezone
import unittest

ROOT = Path(__file__).parents[1]
CATALOG = json.loads((ROOT / 'dist/policies/manifest.json').read_text(encoding="utf-8"))


class PolicyTests(unittest.TestCase):
    def setUp(self):
        self.receipts = {}
        self.writes = []
        def get_item(Key, **kwargs):
            return {'Item': self.receipts[Key['entry']]} if Key['entry'] in self.receipts else {}
        def transaction(TransactItems):
            self.writes.append(TransactItems)
            for action in TransactItems:
                if 'Put' in action:
                    row = action['Put']['Item']
                    self.receipts[row['entry']] = row
        self.api = {'datetime': datetime, 'timezone': timezone, 'typed_values': lambda x: x,
                    'table': SimpleNamespace(name='accounts'),
                    'messages': SimpleNamespace(name='messages', get_item=get_item),
                    'transaction_client': SimpleNamespace(transact_write_items=transaction)}
        source = (ROOT / 'aws/policies.py').read_text(encoding="utf-8").replace("json.loads('__POLICY_CATALOG_JSON__')", repr(CATALOG))
        exec(compile(source, 'policies.py', 'exec'), self.api)

    def request(self, payload, profile=None):
        return self.api['policy_request']({'requestContext': {'routeKey': 'POST /account/policies'}, 'body': json.dumps(payload)}, 'member', profile if profile is not None else {'verifiedAt': 'now'}, lambda status, **data: {'status': status, **data})

    def payload(self):
        return {k: CATALOG[k] for k in ('bundleVersion', 'contentHash', 'language')} | {'agreeToTerms': True, 'acknowledgePrivacy': True}

    def test_snapshot_integrity_and_links(self):
        snapshot = (ROOT / 'dist/policies' / (CATALOG['bundleVersion'] + '.html')).read_text(encoding="utf-8")
        self.assertEqual(hashlib.sha256(snapshot.encode()).hexdigest(), CATALOG['contentHash'])
        for doc in CATALOG['documents']:
            self.assertTrue(doc['path'].startswith('/policies/' + CATALOG['bundleVersion']))
            self.assertIn('id="' + doc['id'] + '"', snapshot)

    def test_only_literal_checked_booleans_accepted(self):
        for field in ('agreeToTerms', 'acknowledgePrivacy'):
            for invalid in (False, None, 'true', 1):
                self.assertEqual(self.request(self.payload() | {field: invalid})['status'], 400)
        self.assertEqual(self.writes, [])

    def test_changed_version_hash_or_language_requires_review(self):
        for field in ('bundleVersion', 'contentHash', 'language'):
            result = self.request(self.payload() | {field: 'old'})
            self.assertEqual(result['status'], 409)
            self.assertEqual(result['code'], 'POLICY_VERSION_CHANGED')
        self.assertFalse(self.writes)

    def test_country_and_deleted_accounts_cannot_be_restored_by_acceptance(self):
        self.assertEqual(self.request(self.payload(), {})['status'], 409)
        self.request(self.payload())
        condition = self.writes[0][0]['Update']['ConditionExpression']
        self.assertIn('attribute_not_exists(deleting)', condition)
        self.assertIn('attribute_not_exists(deleted)', condition)

    def test_retry_preserves_server_timestamp_and_one_receipt(self):
        first = self.request(self.payload() | {'acceptedAt': 'forged'})
        second = self.request(self.payload())
        self.assertEqual(first['status'], 200)
        self.assertEqual(first['acceptance']['acceptedAt'], second['acceptance']['acceptedAt'])
        self.assertNotEqual(first['acceptance']['acceptedAt'], 'forged')
        self.assertEqual(len(self.receipts), 1)
        self.assertEqual(len(self.writes[1]), 1)

    def test_current_status_requires_all_fields_and_new_versions_reprompt(self):
        profile = {'policyBundleVersion': CATALOG['bundleVersion'], 'policyContentHash': CATALOG['contentHash'], 'policyLanguage': CATALOG['language'], 'policyTermsAgreed': True, 'policyPrivacyAcknowledged': True, 'policyAcceptedAt': 'server-time'}
        self.assertTrue(self.api['policy_current'](profile))
        for field in profile:
            self.assertFalse(self.api['policy_current']({k: v for k, v in profile.items() if k != field}))
        self.api['POLICY_CATALOG'] = CATALOG | {'bundleVersion': 'next'}
        self.assertTrue(self.api['policy_status'](profile)['required'])

    def test_guarded_routes_and_accessible_privacy_controls(self):
        for route in ('POST /poems', 'POST /poems/{id}/comments', 'GET /chat', 'GET /chat/unread', 'PUT /chat/{thread}/read', 'GET /chat/{thread}/moderation', 'PUT /chat/{thread}/moderation', 'GET /chat/{id}/images/{image}', 'POST /chat/{id}/images', 'POST /groups', 'POST /rooms'):
            self.assertTrue(self.api['policy_required_route']({'requestContext': {'routeKey': route}}), route)
        for route in ('GET /poems', 'GET /profiles/{id}', 'DELETE /poems/{id}', 'GET /account/settings', 'PUT /account/settings', 'POST /account/delete', 'POST /reports', 'GET /account/policies'):
            self.assertFalse(self.api['policy_required_route']({'requestContext': {'routeKey': route}}), route)
        for action, expected in (('leave', False), ('decline', False), ('invite', True), ('accept', True)):
            self.assertEqual(self.api['policy_required_route']({'requestContext': {'routeKey': 'PUT /groups/{id}'}, 'body': json.dumps({'action': action})}), expected)

    def test_transaction_guard_checks_actor_policy_and_deletion(self):
        operation = self.api['policy_guard']({'ConditionExpression': 'attribute_exists(verifiedAt)', 'ExpressionAttributeValues': {':reward': 5}})
        self.assertEqual(operation['ExpressionAttributeValues'][':reward'], 5)
        self.assertEqual(operation['ExpressionAttributeValues'][':policyHash'], CATALOG['contentHash'])
        self.assertIn('attribute_not_exists(deleted)', operation['ConditionExpression'])
