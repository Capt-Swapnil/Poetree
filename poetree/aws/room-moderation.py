"""Owner moderation scoped to one group/room; never grants global admin access."""
def chat_owner(thread, group=None, room=None):
    if thread.startswith("r."): return os.environ.get("OFFICIAL_ROOM_OWNER_ID", "")
    return (group or room or {}).get("owner", "")


def chat_owner_guard(thread, member, group=None, room=None):
    if chat_owner(thread, group, room) != member: return None
    if group:
        if group.get("closed") or member not in group.get("members", ()): return None
        return [{"ConditionCheck": {"TableName": messages.name, "Key": typed_values({"thread": thread, "entry": "META"}),
            "ConditionExpression": "#owner = :member AND contains(members, :member) AND (attribute_not_exists(closed) OR closed = :no)",
            "ExpressionAttributeNames": {"#owner": "owner"}, "ExpressionAttributeValues": typed_values({":member": member, ":no": False})}}]
    if room:
        if not room.get("active"): return None
        return [{"ConditionCheck": {"TableName": messages.name, "Key": typed_values({"thread": thread, "entry": "META"}),
            "ConditionExpression": "#owner = :member AND active = :yes", "ExpressionAttributeNames": {"#owner": "owner"},
            "ExpressionAttributeValues": typed_values({":member": member, ":yes": True})}}]
    return [] if thread.startswith("r.") else None


def chat_moderation_request(event, member, profile, thread, group, room, reply):
    guards = chat_owner_guard(thread, member, group, room)
    if guards is None: return reply(403, error="Only this room or group’s owner/moderator can manage its messages.")
    route = event["requestContext"]["routeKey"]
    if route.startswith("GET "):
        options = {"KeyConditionExpression": Key("thread").eq(thread) & Key("entry").begins_with("M#"),
                   "ConsistentRead": True, "Limit": 30, "ScanIndexForward": False}
        cursor = (event.get("queryStringParameters") or {}).get("cursor")
        if cursor:
            if not CHAT_MESSAGE_ENTRY.fullmatch(cursor): return reply(400, error="Invalid moderation cursor.")
            options["ExclusiveStartKey"] = {"thread": thread, "entry": cursor}
        page = messages.query(**options)
        return reply(200, owner=member, messages=[{**{key: row[key] for key in
            ("entry", "authorName", "body", "createdAt", "hidden") if key in row}, "restorable": row.get("hiddenAuthority") == "owner"} for row in page["Items"]],
            cursor=(page.get("LastEvaluatedKey") or {}).get("entry"))
    try:
        raw = event.get("body") or ""
        if len(raw) > 4000: raise ValueError()
        data = json.loads(raw)
        entry, action, note, request_id = data["entry"], data["action"], data["note"].strip(), data["id"]
        if not isinstance(entry, str) or not CHAT_MESSAGE_ENTRY.fullmatch(entry) or action not in ("hide", "restore") or not 1 <= len(note) <= 1000 or not isinstance(request_id, str) or not POEM_ID.fullmatch(request_id): raise ValueError()
    except (ValueError, TypeError, KeyError, AttributeError): return reply(400, error="Choose a message, action and moderation reason.")
    key = {"thread": thread, "entry": entry}
    receipt_key = {"thread": thread, "entry": "MOD#" + request_id}
    previous = messages.get_item(Key=receipt_key, ConsistentRead=True).get("Item")
    if previous:
        return reply(200, saved=True) if all(previous.get(k) == v for k, v in {"moderatorId": member, "targetEntry": entry, "action": action, "note": note}.items()) else reply(409, error="This moderation request was already used.")
    content = messages.get_item(Key=key, ConsistentRead=True).get("Item")
    if not content: return reply(404, error="Message unavailable.")
    if content.get("hidden") and content.get("hiddenAuthority") != "owner":
        return reply(403, error="This message is controlled by site moderation. Contact support to appeal.")
    hidden = action == "hide"
    actions = [active_condition(member, require_policy=True), *guards,
        {"Update": {"TableName": messages.name, "Key": typed_values(key),
            "UpdateExpression": "SET #hidden = :hidden, #authority = :authority", "ConditionExpression": "attribute_exists(#entry) AND (attribute_not_exists(#hidden) OR #hidden = :before)" + (" AND #authority = :authority" if content.get("hidden") else ""),
            "ExpressionAttributeNames": {"#entry": "entry", "#hidden": "hidden", "#authority": "hiddenAuthority"}, "ExpressionAttributeValues": typed_values({":hidden": hidden, ":before": bool(content.get("hidden")), ":authority": "owner"})}},
        {"Put": {"TableName": messages.name, "Item": typed_values({**receipt_key, "moderatorId": member, "targetEntry": entry, "action": action, "note": note, "createdAt": datetime.now(timezone.utc).isoformat()}),
            "ConditionExpression": "attribute_not_exists(#entry)", "ExpressionAttributeNames": {"#entry": "entry"}}}]
    if content.get("image"):
        attachment_key = {"thread": thread, "entry": "A#" + content["image"]}
        attachment = messages.get_item(Key=attachment_key, ConsistentRead=True).get("Item")
        if attachment:
            actions.append({"Update": {"TableName": messages.name, "Key": typed_values(attachment_key),
                "UpdateExpression": "SET #hidden = :hidden", "ConditionExpression": "messageId = :message",
                "ExpressionAttributeNames": {"#hidden": "hidden"}, "ExpressionAttributeValues": typed_values({":hidden": hidden, ":message": content["id"]})}})
    try: transaction_client.transact_write_items(TransactItems=actions)
    except ClientError as error:
        if error.response["Error"]["Code"] != "TransactionCanceledException": raise
        return reply(409, error="Message or moderation access changed. Reload before retrying.")
    return reply(200, saved=True)
