"""Consent-based groups using the existing message store."""
def group_item(group_id):
    return messages.get_item(Key={"thread": "g." + group_id, "entry": "META"}, ConsistentRead=True).get("Item")


def group_request(event, member, reply):
    profile = table.get_item(Key={"id": member}, ConsistentRead=True).get("Item", {})
    if not profile.get("verifiedAt"):
        return reply(409, error="Verify your country first.")
    route = event["requestContext"]["routeKey"]
    group_id = (event.get("pathParameters") or {}).get("id")
    try:
        payload = json.loads(event.get("body") or "{}")
        if not isinstance(payload, dict):
            raise ValueError()
    except (ValueError, TypeError):
        return reply(400, error="Invalid group request.")
    serializer = TypeSerializer()
    typed = lambda value: {key: serializer.serialize(v) for key, v in value.items()}
    if route == "POST /groups":
        group_id, name = payload.get("id"), payload.get("name")
        if not isinstance(group_id, str) or not POEM_ID.fullmatch(group_id) or not isinstance(name, str) or not 1 <= len(name.strip()) <= 60:
            return reply(400, error="Enter a group name up to 60 characters.")
        item = {"thread": "g." + group_id, "entry": "META", "name": name.strip(), "owner": member,
                "members": {member}, "version": 1}
        actions = [{"Put": {"TableName": messages.name, "Item": typed(item),
                    "ConditionExpression": "attribute_not_exists(#entry)", "ExpressionAttributeNames": {"#entry": "entry"}}},
                   {"Put": {"TableName": messages.name, "Item": typed({
                       "thread": "U#" + member, "entry": "G#" + group_id, "groupId": group_id,
                   })}}]
        try:
            actions.append(active_condition(member, require_policy=route == "POST /groups" or payload.get("action") not in ("leave", "decline")))
            transaction_client.transact_write_items(TransactItems=actions)
        except ClientError as error:
            if error.response["Error"]["Code"] != "TransactionCanceledException":
                raise
            previous = group_item(group_id)
            if not previous or previous["owner"] != member or previous["name"] != name.strip():
                return reply(409, error="Couldn’t create this group. Try again.")
        return reply(201, id=group_id)

    if not isinstance(group_id, str) or not POEM_ID.fullmatch(group_id):
        return reply(404, error="Group unavailable.")

    for attempt in range(4):
        group = group_item(group_id)
        if not group or group.get("closed"):
            return reply(404, error="Group unavailable.")
        members = set(group.get("members", ()))
        invited = set(group.get("invited", ()))
        owner = group["owner"]
        if route == "GET /groups/{id}":
            if member not in members and member not in invited:
                return reply(403, error="Group unavailable.")
            return reply(200, id=group_id, name=group["name"], owner=owner, moderators=[owner], joined=member in members,
                         members=sorted(members) if member in members else [], invited=sorted(invited) if member == owner else [])
        action = payload.get("action")
        target = member
        check = None
        if action == "invite":
            target = payload.get("poet")
            if member != owner or member not in members:
                return reply(403, error="Only the group owner can invite poets.")
            if not isinstance(target, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", target) or target in members:
                return reply(400, error="Choose another poet.")
            recipient = table.get_item(Key={"id": target}, ConsistentRead=True).get("Item", {})
            if not recipient.get("verifiedAt") or contact_blocked(member, target):
                return reply(403, error="This poet can’t be invited.")
            if target in invited:
                return reply(200, saved=True)
            if not contact_permission(member, recipient, "groupInvites"):
                return reply(403, error="This poet is not accepting group invitations from you.")
            if len(members | invited) >= 50:
                return reply(409, error="This group has reached its 50-person limit.")
            invited.add(target)
            pair, _, _ = social_pair(member, target)
            check = {"ConditionCheck": {"TableName": ledger.name, "Key": typed(pair),
                "ConditionExpression": "(attribute_not_exists(block0) OR block0 = :no) AND (attribute_not_exists(block1) OR block1 = :no)",
                "ExpressionAttributeValues": typed({":no": False})}}
        elif action == "remove":
            if member != owner or member not in members: return reply(403, error="Only the owner/moderator can remove group members.")
            target = payload.get("poet")
            if not isinstance(target, str) or target == owner or target not in members | invited: return reply(400, error="Choose another group member or invitation.")
            members.discard(target)
            invited.discard(target)
        elif action == "accept":
            if member in members:
                return reply(200, saved=True)
            if member not in invited or contact_blocked(member, owner):
                return reply(403, error="This invitation is unavailable.")
            invited.remove(member)
            members.add(member)
            pair, _, _ = social_pair(member, owner)
            check = {"ConditionCheck": {"TableName": ledger.name, "Key": typed(pair),
                "ConditionExpression": "(attribute_not_exists(block0) OR block0 = :no) AND (attribute_not_exists(block1) OR block1 = :no)",
                "ExpressionAttributeValues": typed({":no": False})}}
        elif action == "decline":
            invited.discard(member)
        elif action == "leave":
            if member == owner and len(members) > 1:
                return reply(409, error="The owner can leave once the other members have left.")
            members.discard(member)
            if member == owner:
                invited.clear()
        else:
            return reply(400, error="Choose a group action.")
        updated = dict(group)
        updated["version"] = int(group["version"]) + 1
        for field, value in (("members", members), ("invited", invited)):
            if value:
                updated[field] = value
            else:
                updated.pop(field, None)
        actions = [{"Put": {"TableName": messages.name, "Item": typed(updated),
            "ConditionExpression": "#v = :v", "ExpressionAttributeNames": {"#v": "version"},
            "ExpressionAttributeValues": typed({":v": group["version"]})}}]
        index_key = {"thread": "U#" + target, "entry": "G#" + group_id}
        if action in ("invite", "accept"):
            actions.append({"Put": {"TableName": messages.name, "Item": typed({**index_key, "groupId": group_id})}})
        else:
            actions.append({"Delete": {"TableName": messages.name, "Key": typed(index_key)}})
        if check:
            actions.append(check)
        if action == "invite":
            actions.append(recipient_condition(target, recipient, member, "groupInvites"))
        if action == "remove":
            actions.append({"Put": {"TableName": messages.name, "Item": typed({"thread": "g." + group_id,
                "entry": "MOD#MEMBER#" + str(updated["version"]), "moderatorId": member, "targetMember": target,
                "action": "remove-member", "createdAt": datetime.now(timezone.utc).isoformat()}),
                "ConditionExpression": "attribute_not_exists(#entry)", "ExpressionAttributeNames": {"#entry": "entry"}}})
        actions.append(active_condition(member, require_policy=route == "POST /groups" or payload.get("action") not in ("leave", "decline")))
        try:
            transaction_client.transact_write_items(TransactItems=actions)
            return reply(200, saved=True)
        except ClientError as error:
            if error.response["Error"]["Code"] != "TransactionCanceledException":
                raise
            sleep(.025 * (2 ** attempt))
    return reply(409, error="The group changed. Try again.")
