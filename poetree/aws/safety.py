"""Audited account restrictions and bounded, transactional abuse counters."""
import hashlib
import time


def restriction(profile):
    until = int(profile.get("restrictionUntil", 0))
    return {"state": "banned" if until == 253402300799 else "suspended" if until > int(time.time()) else "active",
            "until": until, "reason": profile.get("restrictionReason", "")}


def abuse_guard(event, member):
    route = event["requestContext"]["routeKey"]
    if not route.startswith(("POST ", "PUT ", "DELETE ")) or route in ("POST /account/delete", "POST /account/security/revoke"):
        return True
    category, short, window, daily = "changes", 60, 60, 3000
    if route == "POST /poems": category, short, window, daily = "poems", 5, 3600, 20
    elif route.endswith("/comments"): category, short, window, daily = "comments", 10, 60, 100
    elif route.startswith("POST /chat"):
        category, short, window, daily = ("images", 10, 60, 100) if route.endswith("/images") else ("messages", 30, 60, 1000)
    elif route.startswith("PUT /groups"): category, short, window, daily = "group-actions", 20, 3600, 100
    elif route == "POST /groups": category, short, window, daily = "groups", 3, 86400, 3
    elif route.startswith("PUT /relationships"): category, short, window, daily = "relationships", 30, 60, 300
    now = int(time.time())
    raw = event.get("body") or ""
    if len(raw) > 700000:
        return False
    # Same operation and body can retry without charging the counters twice.
    fingerprint = hashlib.sha256((route + json.dumps(event.get("pathParameters") or {}, sort_keys=True) + raw).encode()).hexdigest()
    partition = "ABUSE#" + member
    receipt = {"thread": partition, "entry": "REQUEST#" + fingerprint + "#" + str(now // window)}
    if messages.get_item(Key=receipt, ConsistentRead=True).get("Item"):
        return category != "images"
    actions = []
    for period, limit in ((window, short), (86400, daily)):
        key = {"thread": partition, "entry": category + "#" + str(period) + "#" + str(now // period)}
        # A one-day window must occur only once in the transaction.
        if actions and period == window:
            continue
        actions.append({"Update": {"TableName": messages.name, "Key": typed_values(key),
            "UpdateExpression": "SET expires = :expires ADD #n :one", "ConditionExpression": "attribute_not_exists(#n) OR #n < :limit",
            "ExpressionAttributeNames": {"#n": "count"}, "ExpressionAttributeValues": typed_values({":expires": now + 172800, ":one": 1, ":limit": limit})}})
    actions.append({"Put": {"TableName": messages.name, "Item": typed_values({**receipt, "expires": now + 172800}),
        "ConditionExpression": "attribute_not_exists(#e)", "ExpressionAttributeNames": {"#e": "entry"}}})
    # Reposting identical comments with fresh request IDs cannot farm Leaves across poems.
    if category == "comments":
        try:
            body = json.loads(raw).get("body", "")
            if not isinstance(body, str): return False
        except (ValueError, AttributeError): return False
        digest = hashlib.sha256(" ".join(body.casefold().split()).encode()).hexdigest()
        actions.append({"Put": {"TableName": messages.name,
            "Item": typed_values({"thread": partition, "entry": "COMMENT#" + digest + "#" + str(now // 600), "expires": now + 172800}),
            "ConditionExpression": "attribute_not_exists(#e)", "ExpressionAttributeNames": {"#e": "entry"}}})
    for _ in range(3):
        try:
            transaction_client.transact_write_items(TransactItems=actions)
            return True
        except ClientError as error:
            if error.response["Error"]["Code"] != "TransactionCanceledException": raise
            if messages.get_item(Key=receipt, ConsistentRead=True).get("Item"): return category != "images"
            if any(reason.get("Code") == "ConditionalCheckFailed" for reason in error.response.get("CancellationReasons", [])): return False
    return False


def account_moderation(event, claims, profile, reply):
    if profile.get("moderator") is not True or not profile.get("verifiedAt"):
        return reply(403, error="Moderator access is required.")
    member = claims["sub"]
    target = (event.get("pathParameters") or {}).get("id", "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", target): return reply(400, error="Choose a poet.")
    person = table.get_item(Key={"id": target}, ConsistentRead=True).get("Item", {})
    if not person or person.get("deleted") or person.get("deleting"): return reply(404, error="Account unavailable.")
    if event["requestContext"]["routeKey"].startswith("GET"):
        history = messages.query(KeyConditionExpression=Key("thread").eq("ACCOUNTREVIEW#" + target), ScanIndexForward=False, Limit=20, ConsistentRead=True)["Items"]
        return reply(200, id=target, name=person.get("name", "Poetree member"), revision=int(person.get("restrictionRevision", 0)),
            **restriction(person), history=[{**{key: row[key] for key in ("action", "note", "createdAt", "moderatorId")}, "until": int(row["until"])} for row in history])
    if not recent_auth(claims): return reply(409, error="Sign in again before restricting an account.")
    if target == member or person.get("moderator"): return reply(403, error="Moderator accounts require an operator review.")
    try:
        raw = event.get("body") or ""
        if len(raw) > 3000: raise ValueError()
        data = json.loads(raw)
        action, note, request_id, revision = data["action"], data["note"].strip(), data["id"], data["revision"]
        if action not in ("suspend", "ban", "restore") or not 10 <= len(note) <= 1000 or not POEM_ID.fullmatch(request_id) or type(revision) is not int: raise ValueError()
        hours = data.get("hours", 24)
        if type(hours) is not int or not 1 <= hours <= 720: raise ValueError()
    except (ValueError, TypeError, KeyError, AttributeError): return reply(400, error="Choose an action, duration and a review note of 10–1,000 characters.")
    receipt = {"thread": "ACCOUNTRECEIPT#" + target, "entry": request_id}
    previous = messages.get_item(Key=receipt, ConsistentRead=True).get("Item")
    if previous:
        return reply(200, saved=True) if previous.get("moderatorId") == member and previous.get("action") == action and previous.get("note") == note else reply(409, error="This review request was already used.")
    now = int(time.time())
    until = 253402300799 if action == "ban" else now + hours * 3600 if action == "suspend" else 0
    stamp = datetime.now(timezone.utc).isoformat()
    condition = "restrictionRevision = :revision" if revision else "attribute_not_exists(restrictionRevision)"
    values = {":until": until, ":note": note, ":next": revision + 1, ":now": now}
    if revision: values[":revision"] = revision
    audit = {"action": action, "note": note, "until": until, "moderatorId": member, "createdAt": stamp}
    try:
        transaction_client.transact_write_items(TransactItems=[
            {"ConditionCheck": {"TableName": table.name, "Key": typed_values({"id": member}),
                "ConditionExpression": "moderator = :yes AND attribute_exists(verifiedAt) AND (attribute_not_exists(restrictionUntil) OR restrictionUntil <= :now)",
                "ExpressionAttributeValues": typed_values({":yes": True, ":now": now})}},
            {"Update": {"TableName": table.name, "Key": typed_values({"id": target}),
                "UpdateExpression": "SET restrictionUntil = :until, restrictionReason = :note, restrictionRevision = :next, sessionValidAfter = :now",
                "ConditionExpression": condition + " AND attribute_not_exists(deleting) AND attribute_not_exists(deleted) AND (attribute_not_exists(moderator) OR moderator = :no)",
                "ExpressionAttributeValues": typed_values({**values, ":no": False})}},
            {"Put": {"TableName": messages.name, "Item": typed_values({"thread": "ACCOUNTREVIEW#" + target, "entry": stamp + "#" + request_id, **audit})}},
            {"Put": {"TableName": messages.name, "Item": typed_values({**receipt, **audit}), "ConditionExpression": "attribute_not_exists(#e)", "ExpressionAttributeNames": {"#e": "entry"}}},
        ])
    except ClientError as error:
        if error.response["Error"]["Code"] != "TransactionCanceledException": raise
        return reply(409, error="Account or moderator access changed. Reload before reviewing again.")
    return reply(200, saved=True)
