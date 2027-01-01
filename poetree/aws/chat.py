"""Authenticated conversations, official rooms and private image attachments."""
import uuid

CHAT_MESSAGE_ENTRY = re.compile(r"M#(?:9[0-9]{19}|\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)#[a-f0-9-]{36}")

OFFICIAL_ROOMS = [
    ("cafe", "Poetree Café"), ("midnight", "Midnight Ink"), ("writers", "Writers’ Circle"),
    ("open-mic", "The Open Mic"), ("global", "Global Lounge"), ("books", "Book Club"),
]


def chat_request(event, member, reply):
    route = event["requestContext"]["routeKey"]
    profile = table.get_item(Key={"id": member}, ConsistentRead=True).get("Item", {})
    if not profile.get("verifiedAt"):
        return reply(409, error="Verify your country to chat.")
    hidden = set(profile.get("ignoredUsers", ())) | set(profile.get("blockedUsers", ()))
    if route == "GET /chat/unread":
        return reply(200, **chat_unread_summary(member, profile))
    if route == "GET /chat":
        options = {"KeyConditionExpression": Key("thread").eq("PUBLICROOMS"), "ConsistentRead": True, "Limit": 25}
        cursor = (event.get("queryStringParameters") or {}).get("roomCursor")
        if cursor:
            if not POEM_ID.fullmatch(cursor):
                return reply(400, error="Invalid room cursor.")
            options["ExclusiveStartKey"] = {"thread": "PUBLICROOMS", "entry": cursor}
        public = messages.query(**options)
        rows = chat_user_rows(member)
        groups = []
        for row in rows:
            if not row.get("groupId"):
                continue
            group = group_item(row["groupId"])
            if not group:
                continue
            joined = member in group.get("members", ())
            if joined or (member in group.get("invited", ()) and not contact_blocked(member, group["owner"]) and group["owner"] not in hidden):
                groups.append({"id": row["groupId"], "name": group["name"], "joined": joined, "owner": group["owner"]})
        return reply(200, **chat_unread_summary(member, profile, rows), groups=groups, membership=membership(profile), roomCursor=(public.get("LastEvaluatedKey") or {}).get("entry"),
                     rooms=[{"id": "r." + key, "name": name, "official": True} for key, name in OFFICIAL_ROOMS] +
                           [{"id": "p." + row["entry"], "name": row["name"], "owner": row["owner"]} for row in public["Items"]],
                     conversations=[{"id": row["conversation"], "name": row["name"], "poet": row["poet"]}
                                    for row in rows if row.get("poet") and row["poet"] not in hidden and not contact_blocked(member, row["poet"])])

    thread = (event.get("pathParameters") or {}).get("thread", "")
    parts = thread.split(".")
    other = None
    group = None
    room = None
    can_send, images_allowed, existing_dm = True, True, False
    if len(parts) == 2 and parts[0] == "r" and parts[1] in dict(OFFICIAL_ROOMS):
        title = dict(OFFICIAL_ROOMS)[parts[1]]
    elif len(parts) == 2 and parts[0] == "p" and POEM_ID.fullmatch(parts[1]):
        room = public_room(parts[1])
        if not room or not room.get("active"):
            return reply(403, error="Room unavailable.")
        title = room["name"]
    elif len(parts) == 3 and parts[0] == "d" and member in parts[1:] and parts[1] < parts[2]:
        if not all(re.fullmatch(r"[A-Za-z0-9_-]{1,128}", value) for value in parts[1:]):
            return reply(404, error="Conversation unavailable.")
        other = parts[2] if member == parts[1] else parts[1]
        recipient = table.get_item(Key={"id": other}, ConsistentRead=True).get("Item", {})
        if not recipient.get("verifiedAt") or contact_blocked(member, other):
            return reply(403, error="Conversation unavailable.")
        title = recipient.get("name") or "Poetree member"
        existing_dm = bool(messages.get_item(Key={"thread": "U#" + other, "entry": "D#" + member}, ConsistentRead=True).get("Item"))
        can_send = existing_dm or contact_permission(member, recipient, "dmPolicy")
        images_allowed = bool(privacy_settings(profile)["privateImages"] and privacy_settings(recipient)["privateImages"])
    elif len(parts) == 2 and parts[0] == "g" and POEM_ID.fullmatch(parts[1]):
        group = group_item(parts[1])
        if not group or group.get("closed") or member not in group.get("members", ()):
            return reply(403, error="Conversation unavailable.")
        title = group["name"]
        images_allowed = bool(privacy_settings(profile)["privateImages"])
    else:
        return reply(403, error="Conversation unavailable.")

    owner = chat_owner(thread, group, room)
    if route in ("GET /chat/{thread}/moderation", "PUT /chat/{thread}/moderation"):
        return chat_moderation_request(event, member, profile, thread, group, room, reply)

    def key(entry):
        return {"thread": thread, "entry": entry}

    def allowed(author):
        return author == member or (author not in hidden and not contact_blocked(member, author))

    def image_item(image_id):
        if not isinstance(image_id, str) or not POEM_ID.fullmatch(image_id):
            return None
        return messages.get_item(Key=key("A#" + image_id), ConsistentRead=True).get("Item")

    if route == "GET /chat/{thread}/images/{id}":
        if (other or group) and (not privacy_settings(profile)["privateImages"] or (other and not images_allowed)):
            return reply(403, error="Private images are turned off in chat preferences.")
        item = image_item((event.get("pathParameters") or {}).get("id"))
        if not item or item.get("hidden") or not item.get("published") or not allowed(item["authorId"]):
            return reply(404, error="Image unavailable.")
        url = image_store.generate_presigned_url("get_object",
            Params={"Bucket": os.environ["CHAT_BUCKET"], "Key": item["object"],
                    "ResponseContentType": "image/jpeg", "ResponseContentDisposition": "inline"},
            ExpiresIn=60)
        return reply(200, url=url)

    if route == "GET /chat/{thread}":
        read_through = chat_sequence(thread)
        options = {"KeyConditionExpression": Key("thread").eq(thread) & Key("entry").begins_with("M#"),
                   "ConsistentRead": True, "ScanIndexForward": False, "Limit": 30}
        cursor = (event.get("queryStringParameters") or {}).get("cursor")
        if cursor:
            if not CHAT_MESSAGE_ENTRY.fullmatch(cursor):
                return reply(400, error="Invalid message cursor.")
            options["ExclusiveStartKey"] = key(cursor)
        result = messages.query(**options)
        rows = [{"id": row["id"], "entry": row["entry"], "authorId": row["authorId"], "authorName": row["authorName"],
                 "body": row["body"], "image": row.get("image"), "createdAt": row["createdAt"]}
                for row in result["Items"] if not row.get("hidden") and allowed(row["authorId"])]
        authors = {member: profile}
        peer_ids = {row["authorId"] for row in rows} - {member}
        if peer_ids:
            batch = database.batch_get_item(RequestItems={table.name: {"Keys": [{"id": author} for author in sorted(peer_ids)], "ConsistentRead": True,
                "ProjectionExpression": "#id, #photo, #verified, #deleting, #deleted", "ExpressionAttributeNames": {"#id": "id", "#photo": "photo", "#verified": "verifiedAt", "#deleting": "deleting", "#deleted": "deleted"}}})
            if batch.get("UnprocessedKeys"): return reply(503, error="Chat profiles are busy. Please retry.")
            authors.update({person["id"]: person for person in batch.get("Responses", {}).get(table.name, [])})
        photos = {author: person.get("photo", "") for author, person in authors.items()
                  if person.get("verifiedAt") and not person.get("deleting") and not person.get("deleted")}
        return reply(200, authorPhotos=photos, owner=owner, canModerate=bool(owner and owner == member), readThrough=None if cursor else read_through, canSend=can_send, privateImagesAllowed=images_allowed if other else privacy_settings(profile)["privateImages"] if group else True,
                     title=title, poet=other, group=parts[1] if group else None, room=parts[1] if room else None, messages=list(reversed(rows)),
                     cursor=(result.get("LastEvaluatedKey") or {}).get("entry"))

    try:
        raw = event.get("body") or ""
        if len(raw) > 700000:
            raise ValueError()
        data = json.loads(raw)
        if not isinstance(data, dict):
            raise ValueError()
    except (ValueError, TypeError):
        return reply(400, error="Invalid chat request.")
    if route == "PUT /chat/{thread}/read":
        guards = []
        if other:
            pair_key, _, _ = social_pair(member, other)
            guards.append({"ConditionCheck": {"TableName": ledger.name, "Key": typed_values(pair_key),
                "ConditionExpression": "(attribute_not_exists(block0) OR block0 = :no) AND (attribute_not_exists(block1) OR block1 = :no)",
                "ExpressionAttributeValues": typed_values({":no": False})}})
        if group:
            guards.append({"ConditionCheck": {"TableName": messages.name, "Key": typed_values(key("META")),
                "ConditionExpression": "contains(members, :member) AND (attribute_not_exists(closed) OR closed = :no)",
                "ExpressionAttributeValues": typed_values({":member": member, ":no": False})}})
        if room:
            guards.append({"ConditionCheck": {"TableName": messages.name, "Key": typed_values(key("META")),
                "ConditionExpression": "active = :yes", "ExpressionAttributeValues": typed_values({":yes": True})}})
        return chat_mark_read(thread, member, profile, data.get("through"), guards, reply)
    if not can_send:
        return reply(403, error="This poet is not accepting new private conversations from you.")
    if (route == "POST /chat/{thread}/images" or data.get("image")) and (other or group) and not images_allowed:
        return reply(403, error="Private images are turned off in chat preferences.")

    if route == "POST /chat/{thread}/images":
        photo = data.get("photo")
        try:
            content = sanitize_image(photo)
        except ValueError as error:
            return reply(400, error=str(error))
        image_id = str(uuid.uuid4())
        object_key = "chat/" + image_id + ".jpg"
        image_store.put_object(Bucket=os.environ["CHAT_BUCKET"], Key=object_key, Body=content,
                               ContentType="image/jpeg", ServerSideEncryption="AES256")
        actions = [recipient_condition(member, profile, require_policy=True), {"Put": {"TableName": messages.name,
            "Item": typed_values({**key("A#" + image_id), "authorId": member, "object": object_key})}}]
        if other:
            actions.append(recipient_condition(other, recipient, member, None if existing_dm else "dmPolicy"))
        try:
            transaction_client.transact_write_items(TransactItems=actions)
        except ClientError:
            image_store.delete_object(Bucket=os.environ["CHAT_BUCKET"], Key=object_key)
            return reply(409, error="Chat preferences changed. Try again.")
        return reply(201, image=image_id)

    message_id, body, image = data.get("id"), data.get("body", ""), data.get("image")
    stamp = data.get("createdAt")
    if not isinstance(message_id, str) or not POEM_ID.fullmatch(message_id) or not isinstance(body, str) or len(body) > 2000:
        return reply(400, error="Enter a message up to 2,000 characters.")
    if not isinstance(stamp, str) or not DATE.fullmatch(stamp):
        return reply(400, error="Invalid message timestamp.")
    if abs((datetime.now(timezone.utc) - datetime.fromisoformat(stamp.replace("Z", "+00:00"))).total_seconds()) > 86400:
        return reply(400, error="This message draft has expired.")
    attachment = image_item(image) if image else None
    if image and (not attachment or attachment.get("hidden") or attachment["authorId"] != member):
        return reply(400, error="Attach your own image.")
    if not body.strip() and not image:
        return reply(400, error="Write a message or attach an image.")
    receipt_key = key("R#" + member + "#" + message_id)
    receipt = messages.get_item(Key=receipt_key, ConsistentRead=True).get("Item")
    if receipt:
        if receipt["body"] != body.strip() or receipt.get("image") != image:
            return reply(409, error="This message request was already used.")
        return reply(200, sent=True)
    serializer = TypeSerializer()
    typed = lambda values: {k: serializer.serialize(v) for k, v in values.items()}
    previous_sequence = chat_sequence(thread)
    if previous_sequence >= CHAT_SEQUENCE_LIMIT: return reply(409, error="Conversation capacity reached.")
    sequence = previous_sequence + 1
    stamp = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    message = {**key("M#9" + str(sequence).zfill(19) + "#" + message_id), "sequence": sequence, "id": message_id, "body": body.strip(),
               "createdAt": stamp, "authorId": member, "authorName": profile.get("name") or "Poetree member"}
    receipt = {**receipt_key, "body": body.strip()}
    if image:
        message["image"] = receipt["image"] = image
    actions = [{"Put": {"TableName": messages.name, "Item": typed(item),
                       "ConditionExpression": "attribute_not_exists(#entry)",
                       "ExpressionAttributeNames": {"#entry": "entry"}}} for item in (message, receipt)]
    actions.append({"Update": {"TableName": messages.name, "Key": typed(key("CHATSEQUENCE")),
        "UpdateExpression": "SET #sequence = :next", "ConditionExpression": "attribute_not_exists(#sequence) OR #sequence = :previous",
        "ExpressionAttributeNames": {"#sequence": "sequence"}, "ExpressionAttributeValues": typed({":next": sequence, ":previous": previous_sequence})}})
    actions.append(recipient_condition(member, profile, require_policy=True))
    if group:
        actions.append({"ConditionCheck": {"TableName": messages.name, "Key": typed(key("META")),
            "ConditionExpression": "contains(members, :member)", "ExpressionAttributeValues": typed({":member": member})}})
    if room:
        actions.append({"ConditionCheck": {"TableName": messages.name, "Key": typed(key("META")),
            "ConditionExpression": "active = :yes", "ExpressionAttributeValues": typed({":yes": True})}})
    if image:
        actions.append({"Update": {"TableName": messages.name, "Key": typed(key("A#" + image)),
            "UpdateExpression": "SET published = :yes, messageId = :message",
            "ConditionExpression": "(attribute_not_exists(#hidden) OR #hidden = :no) AND (attribute_not_exists(messageId) OR messageId = :message)",
            "ExpressionAttributeNames": {"#hidden": "hidden"},
            "ExpressionAttributeValues": typed({":yes": True, ":message": message_id, ":no": False})}})
    if other:
        actions.append(recipient_condition(other, recipient, member, None if existing_dm else "dmPolicy"))
        for owner, poet, name in [(member, other, title), (other, member, profile.get("name") or "Poetree member")]:
            actions.append({"Put": {"TableName": messages.name, "Item": typed({
                "thread": "U#" + owner, "entry": "D#" + poet, "conversation": thread, "poet": poet, "name": name,
            })}})
        pair_key, _, _ = social_pair(member, other)
        actions.append({"ConditionCheck": {"TableName": ledger.name, "Key": typed(pair_key),
            "ConditionExpression": "(attribute_not_exists(block0) OR block0 = :no) AND (attribute_not_exists(block1) OR block1 = :no)",
            "ExpressionAttributeValues": typed({":no": False})}})
    try:
        transaction_client.transact_write_items(TransactItems=actions)
    except ClientError as error:
        if error.response["Error"]["Code"] != "TransactionCanceledException":
            raise
        return reply(409, error="The message couldn’t be sent. Try again.")
    return reply(201, sent=True)
