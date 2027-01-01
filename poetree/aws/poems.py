"""Public poem feed and authenticated publishing."""
import base64
import binascii
import json
import re
from datetime import datetime, timezone

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

POEM_ID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
DATE = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z")
PAGE_SIZE = 12


def engagement_counts(item):
    return {"likeCount": int(item.get("likeCount", 0)), "commentCount": int(item.get("commentCount", 0))}


def poem_fields(item, full=False):
    fields = ("id", "authorId", "authorName", "title", "language", "createdAt", "excerpt")
    result = {key: item[key] for key in fields}
    result["themes"] = item.get("themes", [])
    result["kind"] = item.get("kind", "poem")
    if full:
        result["body"] = item["body"]
    result.update(engagement_counts(item))
    return result


def decode_cursor(token):
    if not isinstance(token, str) or len(token) > 400:
        raise ValueError("Invalid cursor")
    value = json.loads(base64.b64decode(token, altchars=b"-_", validate=True))
    if not isinstance(value, dict) or set(value) != {"id", "feed", "chronology"}:
        raise ValueError("Invalid cursor")
    if value["feed"] != "public" or not all(isinstance(s, str) for s in value.values()):
        raise ValueError("Invalid cursor")
    when, separator, poem_id = value["chronology"].partition("#")
    if not separator or poem_id != value["id"] or not DATE.fullmatch(when) or not POEM_ID.fullmatch(poem_id):
        raise ValueError("Invalid cursor")
    return value


def poem_request(event, accounts, poems, reply, claims=None):
    route = event["requestContext"]["routeKey"]
    if route == "PUT /poems/{id}/themes":
        poem_id = (event.get("pathParameters") or {}).get("id", "")
        try:
            if not POEM_ID.fullmatch(poem_id) or len(event.get("body") or "") > 1000:
                raise ValueError()
            themes = valid_themes(json.loads(event.get("body") or "{}")["themes"])
        except (ValueError, TypeError, KeyError):
            return reply(400, error="Choose up to three poem themes.")
        previous = poems.get_item(Key={"id": poem_id}, ConsistentRead=True).get("Item")
        if not previous or previous["authorId"] != claims["sub"] or previous.get("hidden") or previous.get("kind") == "post":
            return reply(404, error="Poem unavailable.")
        updated = {**previous, "themes": themes}
        serializer = TypeSerializer()
        typed = lambda fields: {key: serializer.serialize(value) for key, value in fields.items()}
        try:
            transaction_client.transact_write_items(TransactItems=[
                {"Update": {"TableName": poems.name, "Key": typed({"id": poem_id}),
                    "UpdateExpression": "SET #themes = :themes", "ConditionExpression": "authorId = :owner AND (attribute_not_exists(#hidden) OR #hidden = :no)",
                    "ExpressionAttributeNames": {"#hidden": "hidden", "#themes": "themes"}, "ExpressionAttributeValues": typed({":themes": themes, ":owner": claims["sub"], ":no": False})}},
                {"Put": {"TableName": messages.name, "Item": typed(search_document("poems", updated))}},
            ])
        except ClientError as error:
            if error.response["Error"]["Code"] != "TransactionCanceledException":
                raise
            return reply(409, error="This poem changed. Refresh and try again.")
        return reply(200, themes=themes)
    if route == "GET /poems":
        options = {
            "IndexName": "Latest",
            "KeyConditionExpression": Key("feed").eq("public"),
            "ScanIndexForward": False,
            "Limit": PAGE_SIZE,
        }
        cursor = (event.get("queryStringParameters") or {}).get("cursor")
        if cursor is not None:
            try:
                options["ExclusiveStartKey"] = decode_cursor(cursor)
            except (ValueError, TypeError, binascii.Error):
                return reply(400, error="Invalid feed cursor.")
        result = poems.query(**options)
        next_key = result.get("LastEvaluatedKey")
        next_cursor = base64.urlsafe_b64encode(json.dumps(next_key).encode()).decode() if next_key else None
        items = result["Items"]
        if not items:
            return reply(200, poems=[], cursor=next_cursor)
        snapshot = database.batch_get_item(RequestItems={poems.name: {
            "Keys": [{"id": item["id"]} for item in items],
            "ProjectionExpression": "id, body, likeCount, commentCount, #hidden, #kind",
            "ExpressionAttributeNames": {"#hidden": "hidden", "#kind": "kind"},
            "ConsistentRead": True,
        }})
        counts = {item["id"]: {**engagement_counts(item), "body": item["body"], "kind": item.get("kind", "poem")} for item in snapshot["Responses"][poems.name] if not item.get("hidden")}
        return reply(200, poems=[
            {**poem_fields(item), **counts.get(item["id"], {})}
            for item in items if item["id"] in counts
        ], cursor=next_cursor)

    if route in ("GET /poems/{id}", "DELETE /poems/{id}"):
        poem_id = (event.get("pathParameters") or {}).get("id", "")
        if not POEM_ID.fullmatch(poem_id):
            return reply(404, error="Poem unavailable.")
        if route.startswith("GET "):
            item = poems.get_item(Key={"id": poem_id}, ConsistentRead=True).get("Item")
            return reply(200, poem=poem_fields(item, full=True)) if item and not item.get("hidden") else reply(404, error="Poem unavailable.")
        serializer = TypeSerializer()
        typed = lambda fields: {k: serializer.serialize(v) for k,v in fields.items()}
        for attempt in range(4):
            previous = poems.get_item(Key={"id":poem_id},ConsistentRead=True).get("Item")
            if not previous or previous.get("hidden") or previous["authorId"] != claims["sub"]:
                return reply(404,error="Poem unavailable.")
            count = int(previous.get("likeCount",0))
            actions = [{"Delete":{"TableName":poems.name,"Key":typed({"id":poem_id}),
                "ConditionExpression":"authorId = :owner AND (attribute_not_exists(#hidden) OR #hidden = :no) AND (attribute_not_exists(likeCount) OR likeCount = :count)",
                "ExpressionAttributeNames":{"#hidden":"hidden"},
                "ExpressionAttributeValues":typed({":owner":claims["sub"],":count":count,":no":False})}}]
            if count:
                actions.append({"Delete":{"TableName":messages.name,"Key":typed(ranking_key(poem_id,count))}})
            actions.append({"Delete":{"TableName":messages.name,"Key":typed({"thread":"SEARCH#POEMS","entry":previous["chronology"]})}})
            actions.append({"Put":{"TableName":messages.name,"Item":typed({"thread":"POEMIDS","entry":poem_id,"reserved":True})}})
            try:
                transaction_client.transact_write_items(TransactItems=actions)
                return reply(200,deleted=True)
            except ClientError as error:
                if error.response["Error"]["Code"] != "TransactionCanceledException":
                    raise
                sleep(.025 * (2**attempt))
        return reply(409,error="This poem changed. Try again.")

    profile = accounts.get_item(Key={"id": claims["sub"]}, ConsistentRead=True).get("Item", {})
    if not profile.get("verifiedAt"):
        return reply(409, error="Verify your country before publishing.")
    try:
        raw = event.get("body") or ""
        if len(raw) > 100000:
            return reply(413, error="This poem is too long to publish.")
        payload = json.loads(raw)
        poem_id = payload["id"]
        title = payload["title"].strip()
        body = payload["body"].replace("\r\n", "\n").replace("\r", "\n")
        language = payload["language"].strip()
        kind = payload.get("kind", "poem")
        if kind not in ("poem", "post"): raise ValueError()
        themes = valid_themes(payload.get("themes", []))
        if not POEM_ID.fullmatch(poem_id) or not 1 <= len(title) <= 100 or not body.strip() or len(body) > 15000:
            raise ValueError()
        if not 1 <= len(language) <= 40:
            raise ValueError()
    except (ValueError, TypeError, KeyError, AttributeError):
        return reply(400, error="Enter a title, a language and a poem up to 15,000 characters.")

    now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    excerpt = "\n".join(body.split("\n")[:4])
    if len(excerpt) > 360:
        excerpt = excerpt[:360].rstrip() + "…"
    item = {
        "id": poem_id, "feed": "public", "chronology": now + "#" + poem_id, "createdAt": now,
        "authorId": claims["sub"], "authorName": profile.get("name") or "Poetree member",
        "title": title, "body": body, "language": language, "excerpt": excerpt, "themes": themes, "kind": kind,
    }
    serializer = TypeSerializer()
    typed = lambda fields: {k:serializer.serialize(v) for k,v in fields.items()}
    try:
        transaction_client.transact_write_items(TransactItems=[
            {"Put":{"TableName":messages.name,"Item":typed({"thread":"POEMIDS","entry":poem_id,"reserved":True}),"ConditionExpression":"attribute_not_exists(#e)","ExpressionAttributeNames":{"#e":"entry"}}},
            *([{"Put":{"TableName":messages.name,"Item":typed(search_document("poems",item))}}] if kind == "poem" else []),
            {"Put":{"TableName":poems.name,"Item":typed(item),"ConditionExpression":"attribute_not_exists(id)"}},
            {"Put":{"TableName":engagement.name,"Item":typed({"poemId":poem_id,"entry":"PUBLISH#"+claims["sub"]}),
                    "ConditionExpression":"attribute_not_exists(#e)","ExpressionAttributeNames":{"#e":"entry"}}},
            *([{"Update":policy_guard({"TableName":accounts.name,"Key":typed({"id":claims["sub"]}),
                       "UpdateExpression":"ADD xp :xp","ConditionExpression":"attribute_exists(verifiedAt)",
                       "ExpressionAttributeValues":typed({":xp":15})})}] if kind == "poem" else [active_condition(claims["sub"], require_policy=True)]),
        ])
    except ClientError as error:
        if error.response["Error"]["Code"] != "TransactionCanceledException":
            raise
        existing = poems.get_item(Key={"id": poem_id}, ConsistentRead=True).get("Item") or {}
        if existing.get("hidden"):
            return reply(409, error="This publication is unavailable.")
        if existing.get("kind", "poem") != kind or not all(existing.get(key) == item[key] for key in ("authorId", "title", "body", "language")) or existing.get("themes", []) != themes:
            return reply(409, error="Couldn’t reuse this publication request. Review the poem and try again.")
        return reply(200, poem=poem_fields(existing, full=True))
    return reply(201, poem=poem_fields(item, full=True))
