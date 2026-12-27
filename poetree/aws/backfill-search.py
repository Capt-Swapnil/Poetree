"""Index existing public poems and verified profiles. Run as a trusted AWS operator."""
import base64
import binascii
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import tempfile


def main():
    region = os.environ.get("AWS_REGION", "us-east-1")
    stack = os.environ.get("POETREE_STACK", "poetree-accounts")
    build = runpy.run_path(str(Path(__file__).with_name("search.py")))["search_document"]
    with tempfile.TemporaryDirectory(prefix="poetree-search-") as directory:
        def aws(service, operation, payload):
            file = Path(directory) / "request.json"
            file.write_text(json.dumps(payload), encoding="utf-8")
            result = subprocess.run(["aws", service, operation, "--region", region, "--no-cli-pager", "--output", "json",
                                     "--cli-input-json", "file://" + str(file)], text=True, capture_output=True, encoding="utf-8",
                                     env={**os.environ, "PYTHONIOENCODING": "utf-8", "PYTHONUTF8": "1", "AWS_CLI_FILE_ENCODING": "UTF-8"})
            if result.returncode:
                raise subprocess.CalledProcessError(result.returncode, result.args, stderr=result.stderr)
            return json.loads(result.stdout or "null")
        def resource(name):
            return aws("cloudformation", "describe-stack-resource", {"StackName": stack, "LogicalResourceId": name})["StackResourceDetail"]["PhysicalResourceId"]
        def plain(value):
            if "S" in value: return value["S"]
            if "BOOL" in value: return value["BOOL"]
            if "L" in value: return [plain(item) for item in value["L"]]
            if "N" in value: return int(value["N"])
            return None
        def typed(value):
            if isinstance(value, str): return {"S": value}
            if isinstance(value, list): return {"L": [typed(item) for item in value]}
            raise ValueError("Unexpected search document value.")
        destination = resource("Messages")
        total = 0
        for kind, source in (("poems", "Poems"), ("poets", "Accounts")):
            fields = ("id", "chronology", "title", "body", "authorName", "language", "themes", "hidden") if kind == "poems" else ("id", "name", "bio", "verifiedAt")
            request = {"TableName": resource(source), "ConsistentRead": True, "Limit": 50,
                       "ProjectionExpression": ", ".join("#f" + str(i) for i in range(len(fields))),
                       "ExpressionAttributeNames": {"#f" + str(i): value for i, value in enumerate(fields)}}
            while True:
                page = aws("dynamodb", "scan", request)
                for raw in page["Items"]:
                    item = {key: plain(value) for key, value in raw.items()}
                    document = build(kind, item)
                    if document:
                        try:
                            aws("dynamodb", "put-item", {"TableName": destination, "Item": {key: typed(value) for key, value in document.items()},
                                "ConditionExpression": "attribute_not_exists(#entry)", "ExpressionAttributeNames": {"#entry": "entry"}})
                            total += 1
                        except subprocess.CalledProcessError as error:
                            if "ConditionalCheckFailedException" not in error.stderr:
                                raise
                if not page.get("LastEvaluatedKey"): break
                request["ExclusiveStartKey"] = page["LastEvaluatedKey"]
        print("Indexed", total, "public search documents.")


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        raise RuntimeError(error.stderr.strip() or "AWS search indexing command failed.") from None
