"""Likes, comments, and first-comment Leaves rewards for public poems."""
from time import sleep
from boto3.dynamodb.types import TypeSerializer

LEAVES_PER_COMMENT = 5
COMMENT_PAGE_SIZE = 15
_COMMENT_KEY = re.compile(r"C#\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z#[a-f0-9-]{36}")


def public_comment(item):
    return {key: item[key] for key in ("id", "entry", "authorId", "authorName", "body", "createdAt")}


def engage_request(event, accounts, poems, engagement, reply, claims=None):
    route = event["requestContext"]["routeKey"]
    poem_id = (event.get("pathParameters") or {}).get("id", "")
    if not POEM_ID.fullmatch(poem_id):
        return reply(404, error="Poem unavailable.")
    poem_key = {"id": poem_id}
    poem = poems.get_item(Key=poem_key, ConsistentRead=True).get("Item")
    if not poem or poem.get("hidden"):
        return reply(404, error="Poem unavailable.")

    def entry_key(key):
        return {"poemId": poem_id, "entry": key}

    def entry(key):
        return engagement.get_item(Key=entry_key(key), ConsistentRead=True).get("Item")

    def latest_counts():
        item = poems.get_item(Key=poem_key, ConsistentRead=True).get("Item", {})
        return engagement_counts(item)

    def wallet(owner):
        profile = accounts.get_item(Key={"id": owner}, ConsistentRead=True).get("Item", {})
        return int(profile.get("leaves", 0))

    if route == "GET /poems/{id}/comments":
        options = {
            "KeyConditionExpression": Key("poemId").eq(poem_id) & Key("entry").begins_with("C#"),
            "ConsistentRead": True,
            "ScanIndexForward": False,
            "Limit": COMMENT_PAGE_SIZE,
        }
        cursor = (event.get("queryStringParameters") or {}).get("cursor")
        if cursor:
            if not _COMMENT_KEY.fullmatch(cursor):
                return reply(400, error="Invalid comment cursor.")
            options["ExclusiveStartKey"] = entry_key(cursor)
        page = engagement.query(**options)
        return reply(200, comments=[public_comment(item) for item in page["Items"] if not item.get("hidden")],
                     cursor=(page.get("LastEvaluatedKey") or {}).get("entry"),
                     **engagement_counts(poem))

    member = claims["sub"]
    if poem.get("kind") != "classic" and contact_blocked(member, poem["authorId"]):
        return reply(403, error="Interaction is unavailable between these accounts.")
    like_key = "L#" + member
    if route == "GET /poems/{id}/like":
        return reply(200, liked=entry(like_key) is not None, **engagement_counts(poem))

    profile = accounts.get_item(Key={"id": member}, ConsistentRead=True).get("Item", {})
    if not profile.get("verifiedAt"):
        return reply(409, error="Verify your country first.")

    try:
        raw = event.get("body") or ""
        if len(raw) > 10000:
            raise ValueError()
        data = json.loads(raw)
        if not isinstance(data, dict):
            raise ValueError()
    except (ValueError, TypeError):
        return reply(400, error="Invalid request.")

    serializer = TypeSerializer()

    def typed(fields):
        return {key: serializer.serialize(value) for key, value in fields.items()}

    def absent_put(item):
        return {"Put": {"TableName": engagement.name, "Item": typed(item),
                        "ConditionExpression": "attribute_not_exists(#entry)",
                        "ExpressionAttributeNames": {"#entry": "entry"}}}

    def count_update(field, delta):
        condition = "attribute_exists(id) AND (attribute_not_exists(#hidden) OR #hidden = :no)"
        values = {":delta": delta, ":no": False}
        if delta < 0:
            condition += " AND #counter >= :minimum"
            values[":minimum"] = 1
        return {"Update": {"TableName": poems.name, "Key": typed(poem_key),
                           "UpdateExpression": "ADD #counter :delta",
                           "ConditionExpression": condition,
                           "ExpressionAttributeNames": {"#counter": field, "#hidden": "hidden"},
                           "ExpressionAttributeValues": typed(values)}}

    def transact(actions):
        try:
            if not any("Update" in action and action["Update"]["TableName"] == accounts.name for action in actions):
                actions.append(active_condition(member, require_policy=route == "POST /poems/{id}/comments"))
            if route == "POST /poems/{id}/comments":
                for action in actions:
                    if "Update" in action and action["Update"]["TableName"] == accounts.name:
                        policy_guard(action["Update"])
            transaction_client.transact_write_items(TransactItems=actions)
            return True
        except ClientError as error:
            details = error.response
            if details["Error"]["Code"] != "TransactionCanceledException":
                raise
            retriable = {"None", "ConditionalCheckFailed", "TransactionConflict", "ThrottlingError", "ProvisionedThroughputExceeded"}
            if any(reason.get("Code") not in retriable for reason in details.get("CancellationReasons", [])):
                raise
            return False

    if route == "PUT /poems/{id}/like":
        liked = data.get("liked")
        if not isinstance(liked, bool):
            return reply(400, error="Choose whether to like this poem.")
        for attempt in range(4):
            current_poem = poems.get_item(Key=poem_key, ConsistentRead=True).get("Item")
            if not current_poem or current_poem.get("hidden"):
                return reply(404, error="Poem unavailable.")
            before = int(current_poem.get("likeCount", 0))
            exists = entry(like_key) is not None
            if exists == liked:
                return reply(200, liked=liked, **latest_counts())
            change = absent_put(entry_key(like_key)) if liked else {"Delete": {
                "TableName": engagement.name, "Key": typed(entry_key(like_key)),
                "ConditionExpression": "attribute_exists(#entry)", "ExpressionAttributeNames": {"#entry": "entry"},
            }}
            update_count = count_update("likeCount", 1 if liked else -1)
            update_count["Update"]["ConditionExpression"] = "attribute_exists(id) AND (attribute_not_exists(#hidden) OR #hidden = :no) AND (attribute_not_exists(#counter) OR #counter = :before)"
            update_count["Update"]["ExpressionAttributeValues"].pop(":minimum", None)
            update_count["Update"]["ExpressionAttributeValues"].update(typed({":before": before}))
            after = before + (1 if liked else -1)
            if after < 0:
                return reply(409, error="Like state changed. Refresh and try again.")
            actions = [change, update_count]
            if before and current_poem.get("kind") not in ("classic", "post"):
                actions.append({"Delete": {"TableName": messages.name, "Key": typed(ranking_key(poem_id, before))}})
            if after and current_poem.get("kind") not in ("classic", "post"):
                actions.append({"Put": {"TableName": messages.name, "Item": typed(ranking_record(current_poem, after))}})
            if transact(actions):
                return reply(200, liked=liked, **latest_counts())
            sleep(0.025 * (2 ** attempt))
        return reply(409, error="The like couldn’t be saved. Try again.")

    comment_id = data.get("id")
    body = data.get("body")
    if not isinstance(comment_id, str) or not POEM_ID.fullmatch(comment_id) or not isinstance(body, str):
        return reply(400, error="Enter a valid public comment.")
    body = body.strip().replace("\r\n", "\n").replace("\r", "\n")
    if not 1 <= len(body) <= 800:
        return reply(400, error="Enter a comment between 1 and 800 characters.")

    stamp = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    comment = {**entry_key("C#" + stamp + "#" + comment_id), "body": body, "id": comment_id,
               "authorId": member, "authorName": profile.get("name") or "Poetree member", "createdAt": stamp}
    request_key = "R#" + member + "#" + comment_id
    reward_key = "E#" + member

    for attempt in range(4):
        receipt = entry(request_key)
        if receipt:
            previous = entry(receipt["commentEntry"])
            if previous and not previous.get("hidden") and previous["body"] == body:
                return reply(200, comment=public_comment(previous), earned=0, leaves=wallet(member), **latest_counts())
            return reply(409, error="This comment request was already used.")
        earned = poem.get("kind") != "post" and member != poem["authorId"] and entry(reward_key) is None
        actions = [
            absent_put(comment),
            absent_put({**entry_key(request_key), "commentEntry": comment["entry"]}),
            count_update("commentCount", 1),
        ]
        if earned:
            actions.extend([
                absent_put(entry_key(reward_key)),
                {"Update": {"TableName": accounts.name, "Key": typed({"id": member}),
                            "UpdateExpression": "ADD #balance :reward, xp :xp",
                            "ConditionExpression": "attribute_exists(verifiedAt)",
                            "ExpressionAttributeNames": {"#balance": "leaves"},
                            "ExpressionAttributeValues": typed({":reward": LEAVES_PER_COMMENT, ":xp": 10})}},
            ])
        if transact(actions):
            return reply(201, comment=public_comment(comment), earned=LEAVES_PER_COMMENT if earned else 0,
                         leaves=wallet(member), **latest_counts())
        sleep(0.025 * (2 ** attempt))
    return reply(409, error="The comment couldn’t be saved. Try again.")
