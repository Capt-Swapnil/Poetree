"""Restriction expiry, decoder boundaries and abuse-control contracts."""
import base64
import binascii
from decimal import Decimal
from io import BytesIO
import json
from pathlib import Path
import runpy
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from PIL import Image

ROOT = Path(__file__).parents[1] / "aws"


class ImageSafetyTests(unittest.TestCase):
    def setUp(self):
        self.decode = runpy.run_path(str(ROOT / "images.py"), init_globals={"base64": base64, "binascii": binascii})["sanitize_image"]

    def jpeg(self, size=(16, 16)):
        buffer = BytesIO()
        Image.new("RGB", size, "green").save(buffer, "JPEG", comment=b"PRIVATE-METADATA")
        return "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode()

    def test_forged_signature_is_not_an_image(self):
        with self.assertRaises(ValueError): self.decode("data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xffpayload\xff\xd9").decode())

    def test_full_decode_strips_metadata_and_trailing_payload(self):
        raw = base64.b64decode(self.jpeg().split(",")[1]) + b"<script>payload</script>"
        clean = self.decode("data:image/jpeg;base64," + base64.b64encode(raw).decode())
        self.assertNotIn(b"PRIVATE-METADATA", clean)
        self.assertNotIn(b"<script>", clean)
        with Image.open(BytesIO(clean)) as result: result.load(); self.assertEqual(result.size, (16, 16))

    def test_truncated_jpeg_rejected(self):
        value = base64.b64decode(self.jpeg().split(",")[1])[:-20]
        with self.assertRaises(ValueError): self.decode("data:image/jpeg;base64," + base64.b64encode(value).decode())

    def test_bad_encoding_and_other_formats_rejected(self):
        for value in (None, "data:image/jpeg;base64,%%%%", "data:image/svg+xml,<svg/>", "data:image/png;base64,AAAA"):
            with self.assertRaises(ValueError): self.decode(value)

    def test_dimensions_are_limited(self):
        with self.assertRaises(ValueError): self.decode(self.jpeg((4097, 1)))
        with self.assertRaises(ValueError): self.decode(self.jpeg((2049, 1)), avatar=True)

    def test_avatar_is_resized(self):
        with Image.open(BytesIO(self.decode(self.jpeg((512, 512)), avatar=True))) as result:
            self.assertEqual(result.size, (256, 256))


class RestrictionTests(unittest.TestCase):
    def setUp(self):
        self.api = runpy.run_path(str(ROOT / "safety.py"), init_globals={"json": json})

    def test_expiry_boundary_and_ban(self):
        with patch("time.time", return_value=1000):
            for profile, expected in (({}, "active"), ({"restrictionUntil": 1000}, "active"), ({"restrictionUntil": 1001}, "suspended"), ({"restrictionUntil": 253402300799}, "banned")):
                self.assertEqual(self.api["restriction"](profile)["state"], expected)

    def test_restricted_contacts_are_unavailable(self):
        api = runpy.run_path(str(ROOT / "settings.py"), init_globals={"json": json})
        with patch("time.time", return_value=1000):
            self.assertTrue(api["account_unavailable"]({"restrictionUntil": 1001}))
            self.assertFalse(api["account_unavailable"]({"restrictionUntil": 1000}))
            self.assertFalse(api["contact_permission"]("friend", {"verifiedAt": "yes", "restrictionUntil": 1001}, "dmPolicy"))

    def test_read_requests_and_deletion_are_not_rate_limited(self):
        for route in ("GET /chat", "POST /account/delete", "POST /account/security/revoke"):
            self.assertTrue(self.api["abuse_guard"]({"requestContext": {"routeKey": route}}, "member"))

    def test_replayed_image_cannot_bypass_counter(self):
        api = runpy.run_path(str(ROOT / "safety.py"), init_globals={"json": json, "messages": SimpleNamespace(get_item=lambda **kw: {"Item": {"expires": 10000000}})})
        self.assertFalse(api["abuse_guard"]({"requestContext": {"routeKey": "POST /chat/{thread}/images"}, "body": "{}"}, "member"))

    def test_account_history_converts_database_numbers(self):
        audit = {"action": "suspend", "note": "A review note", "createdAt": "now", "moderatorId": "moderator", "until": Decimal(2000)}
        api = runpy.run_path(str(ROOT / "safety.py"), init_globals={"json": json, "re": __import__("re"),
            "table": SimpleNamespace(get_item=lambda **kw: {"Item": {"name": "Poet"}}),
            "messages": SimpleNamespace(query=lambda **kw: {"Items": [audit]}),
            "Key": lambda field: SimpleNamespace(eq=lambda value: None)})
        result = api["account_moderation"]({"requestContext": {"routeKey": "GET /admin/accounts/{id}"}, "pathParameters": {"id": "poet"}},
            {"sub": "moderator"}, {"moderator": True, "verifiedAt": "yes"}, lambda status, **values: values)
        self.assertEqual(json.loads(json.dumps(result))["history"][0]["until"], 2000)


if __name__ == "__main__": unittest.main()
