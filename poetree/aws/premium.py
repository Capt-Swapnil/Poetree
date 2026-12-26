"""Server-owned, expiring Premium entitlements and member-created public rooms."""
import time

PUBLIC_ROOM_LIMIT = 3


def membership(profile):
    expires = int(profile.get("premiumUntil", 0))
    return {"active": expires > int(time.time()),
            "expiresAt": datetime.fromtimestamp(expires, timezone.utc).isoformat() if expires else None,
            "roomLimit": PUBLIC_ROOM_LIMIT, "roomCount": int(profile.get("publicRoomCount", 0))}


def public_room(room_id):
    return messages.get_item(Key={"thread": "p." + room_id, "entry": "META"}, ConsistentRead=True).get("Item")


def premium_request(event, member, reply):
    profile = table.get_item(Key={"id": member}, ConsistentRead=True).get("Item", {})
    route = event["requestContext"]["routeKey"]
    if route == "GET /account/membership":
        return reply(200, **membership(profile), checkoutAvailable=False)
    if not profile.get("verifiedAt"):
        return reply(409, error="Verify your country first.")
    room_id = (event.get("pathParameters") or {}).get("id")
    try:
        raw = event.get("body") or "{}"
        if len(raw) > 2000:
            raise ValueError()
        payload = json.loads(raw)
        if not isinstance(payload, dict):
            raise ValueError()
    except (ValueError, TypeError):
        return reply(400, error="Invalid room request.")
    serializer = TypeSerializer()
    typed = lambda values: {k: serializer.serialize(v) for k, v in values.items()}
    if route == "POST /rooms":
        room_id, name = payload.get("id"), payload.get("name")
        if not isinstance(room_id, str) or not POEM_ID.fullmatch(room_id) or not isinstance(name, str) or not 1 <= len(name.strip()) <= 60:
            return reply(400, error="Enter a room name up to 60 characters.")
        previous = public_room(room_id)
        if previous:
            if previous["owner"] == member and previous["name"] == name.strip() and previous.get("active"):
                return reply(200, id=room_id)
            return reply(409, error="This room request was already used.")
        if not membership(profile)["active"]:
            return reply(403, error="An active Premium membership is required to create public rooms.")
        item = {"thread": "p." + room_id, "entry": "META", "owner": member,
                "name": name.strip(), "active": True}
        directory = {"thread": "PUBLICROOMS", "entry": room_id, "owner": member, "name": name.strip()}
        actions = [{"Put": {"TableName": messages.name, "Item": typed(row),
                    "ConditionExpression": "attribute_not_exists(#entry)", "ExpressionAttributeNames": {"#entry": "entry"}}}
                   for row in (item, directory)]
        actions.append({"Update": {"TableName": table.name, "Key": typed({"id": member}),
            "UpdateExpression": "SET publicRoomCount = if_not_exists(publicRoomCount, :zero) + :one",
            "ConditionExpression": "premiumUntil > :now AND attribute_exists(verifiedAt) AND (attribute_not_exists(publicRoomCount) OR publicRoomCount < :limit)",
            "ExpressionAttributeValues": typed({":zero": 0, ":one": 1, ":now": int(time.time()), ":limit": PUBLIC_ROOM_LIMIT})}})
        try:
            transaction_client.transact_write_items(TransactItems=actions)
        except ClientError as error:
            if error.response["Error"]["Code"] != "TransactionCanceledException":
                raise
            previous = public_room(room_id)
            if previous and previous["owner"] == member and previous["name"] == name.strip() and previous.get("active"):
                return reply(200, id=room_id)
            return reply(409, error="Check your Premium membership and three-room limit, then try again.")
        return reply(201, id=room_id)
    if not isinstance(room_id, str) or not POEM_ID.fullmatch(room_id):
        return reply(404, error="Room unavailable.")
    room = public_room(room_id)
    if not room:
        return reply(404, error="Room unavailable.")
    if route == "GET /rooms/{id}":
        return reply(200, id=room_id, name=room["name"], owner=room["owner"], active=room.get("active", False))
    if room["owner"] != member:
        return reply(403, error="Only the room owner can close this room.")
    if payload.get("action") != "close":
        return reply(400, error="Choose close to close this room.")
    if not room.get("active"):
        return reply(200, closed=True)
    try:
        transaction_client.transact_write_items(TransactItems=[
            {"Update": {"TableName": messages.name, "Key": typed({"thread": "p." + room_id, "entry": "META"}),
                "UpdateExpression": "SET active = :no", "ConditionExpression": "#owner = :member AND active = :yes",
                "ExpressionAttributeNames": {"#owner": "owner"},
                "ExpressionAttributeValues": typed({":no": False, ":yes": True, ":member": member})}},
            {"Delete": {"TableName": messages.name, "Key": typed({"thread": "PUBLICROOMS", "entry": room_id})}},
            {"Update": {"TableName": table.name, "Key": typed({"id": member}),
                "UpdateExpression": "SET publicRoomCount = publicRoomCount - :one",
                "ConditionExpression": "publicRoomCount >= :one", "ExpressionAttributeValues": typed({":one": 1})}},
        ])
    except ClientError as error:
        if error.response["Error"]["Code"] != "TransactionCanceledException":
            raise
        latest = public_room(room_id)
        if latest and not latest.get("active"):
            return reply(200, closed=True)
        return reply(409, error="Couldn’t close this room. Try again.")
    return reply(200, closed=True)
