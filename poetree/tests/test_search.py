"""Search matching, pagination and public-data boundaries without AWS."""
import base64
import binascii
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import runpy
import subprocess
from types import SimpleNamespace
import unittest


class Predicate:
    def __init__(self, test): self.test = test
    def __and__(self, other): return Predicate(lambda row: self.test(row) and other.test(row))


class Field:
    def __init__(self, name): self.name = name
    def eq(self, value): return Predicate(lambda row: row.get(self.name) == value)
    def contains(self, value): return Predicate(lambda row: value in row.get(self.name, []))


class SearchTests(unittest.TestCase):
    def setUp(self):
        self.documents = []
        self.items = {}
        self.reads = 0
        self.api = runpy.run_path(str(Path(__file__).parents[1] / "aws" / "search.py"), init_globals={
            "json": json, "base64": base64, "binascii": binascii, "re": re,
            "Key": Field, "Attr": Field,
            "poems": SimpleNamespace(name="poems"), "table": SimpleNamespace(name="accounts"),
            "messages": SimpleNamespace(query=self.query), "database": SimpleNamespace(batch_get_item=self.batch),
            "poem_fields": lambda item, full=False: {"id": item["id"], "title": item["title"]},
            "progression": lambda item: {"level": 1},
        })

    def query(self, **options):
        self.reads += 1
        rows = sorted([row for row in self.documents if options["KeyConditionExpression"].test(row)], key=lambda row: row["entry"], reverse=True)
        if options.get("ExclusiveStartKey"):
            rows = [row for row in rows if row["entry"] < options["ExclusiveStartKey"]["entry"]]
        page = rows[:options["Limit"]]
        result = {"Items": [row for row in page if not options.get("FilterExpression") or options["FilterExpression"].test(row)]}
        if len(rows) > len(page): result["LastEvaluatedKey"] = {key: page[-1][key] for key in ("thread", "entry")}
        return result

    def batch(self, RequestItems):
        name, request = next(iter(RequestItems.items()))
        return {"Responses": {name: [self.items[key["id"]] for key in request["Keys"] if key["id"] in self.items]}}

    def poem(self, number, **changes):
        ident = f"00000000-0000-4000-8000-{number:012d}"
        item = {"id": ident, "title": "Rain and love", "body": "The river remembers.", "language": "English",
                "themes": ["nature"], "authorName": "Poet", "chronology": "2026-12-27T00:00:00.000Z#" + ident, **changes}
        self.items[ident] = item
        document = self.api["search_document"]("poems", item)
        if document: self.documents.append(document)
        return item

    def search(self, **query):
        return self.api["search_request"]({"queryStringParameters": query}, lambda status, **values: {"status": status, **values})

    def test_unicode_case_and_equivalent_language_names(self):
        self.poem(1, title="नदी", language="हिन्दी")
        self.assertEqual(len(self.search(q="नदी", language="hi", theme="nature")["poems"]), 1)
        self.assertEqual(self.api["search_normalize"]("  ＬＯＶＥ  "), "love")

    def test_multiple_words_match_in_any_order_with_both_filters(self):
        self.poem(1)
        self.poem(2, language="French")
        self.poem(3, themes=["grief"])
        self.assertEqual(len(self.search(q="RIVER love", language="en", theme="nature")["poems"]), 1)

    def test_hidden_and_deleted_canonical_records_are_not_returned(self):
        first = self.poem(1)
        second = self.poem(2)
        self.items[first["id"]]["hidden"] = True
        del self.items[second["id"]]
        self.assertEqual(self.search(q="rain")["poems"], [])

    def test_newest_order_and_pagination_do_not_skip_or_duplicate(self):
        for n in range(45): self.poem(n)
        seen, cursor = [], None
        while True:
            page = self.search(q="rain", **({"cursor": cursor} if cursor else {}))
            seen.extend(row["id"] for row in page["poems"])
            cursor = page["cursor"]
            if not cursor: break
        self.assertEqual(len(seen), 45)
        self.assertEqual(len(set(seen)), 45)
        self.assertEqual(seen, sorted(seen, reverse=True))

    def test_sparse_queries_are_bounded_and_can_continue(self):
        for n in range(125): self.poem(n, body="No match")
        page = self.search(q="absent")
        self.assertEqual(self.reads, 5)
        self.assertEqual(page["poems"], [])
        self.assertTrue(page["cursor"])

    def test_cursor_cannot_cross_filters_or_private_partitions(self):
        for n in range(22): self.poem(n)
        cursor = self.search(q="rain")["cursor"]
        self.assertEqual(self.search(q="river", cursor=cursor)["status"], 400)
        encoded = json.loads(base64.urlsafe_b64decode(cursor))
        encoded["key"]["thread"] = "REPORTS"
        tampered = base64.urlsafe_b64encode(json.dumps(encoded).encode()).decode()
        self.assertEqual(self.search(q="rain", cursor=tampered)["status"], 400)

    def test_private_account_fields_are_not_indexed_or_returned(self):
        item = {"id": "poet", "verifiedAt": "verified", "name": "River poet", "bio": "Writing about trees", "country": "IN",
                "email": "private@example.com", "ignoredUsers": {"other"}, "moderator": True}
        self.items[item["id"]] = item
        document = self.api["search_document"]("poets", item)
        self.documents.append(document)
        result = self.search(kind="poets", q="trees")["poets"][0]
        self.assertNotIn("email", result)
        self.assertNotIn("moderator", result)
        self.assertNotIn("private@example.com", document["searchText"])
        self.assertEqual(self.search(kind="poets", q="private@example.com")["poets"], [])

    def test_unverified_poets_are_excluded_and_poem_filters_are_explicit(self):
        self.assertIsNone(self.api["search_document"]("poets", {"id": "unverified"}))
        self.assertEqual(self.search(kind="poets", theme="love")["status"], 400)

    def test_author_tags_are_optional_validated_and_deduplicated(self):
        self.assertEqual(self.api["valid_themes"]([]), [])
        self.assertEqual(self.api["valid_themes"](["love", "love"]), ["love"])
        for value in (["unknown"], ["love", "pain", "nature", "grief"], "love"):
            with self.assertRaises(ValueError): self.api["valid_themes"](value)

    def test_invalid_input_and_cursor_are_rejected(self):
        for query in ({"q": "x" * 101}, {"q": "one two three four five six seven"}, {"cursor": "bad"}, {"kind": "messages"}, {"theme": "unknown"}):
            self.assertEqual(self.search(**query)["status"], 400)

    def test_browser_and_backend_theme_catalogs_match(self):
        result = subprocess.run(["node", "--input-type=module", "-e",
            'import {poemThemes} from "./dist/src/discovery.js"; process.stdout.write(JSON.stringify(poemThemes))'],
            cwd=Path(__file__).parents[1], text=True, capture_output=True, check=True, encoding="utf-8")
        self.assertEqual(json.loads(result.stdout), self.api["POEM_THEMES"])


if __name__ == "__main__": unittest.main()
