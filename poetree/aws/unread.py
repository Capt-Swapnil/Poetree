"""Private unread watermarks over canonical messages; no sender-visible receipts."""
CHAT_SEQUENCE_LIMIT = 2 ** 53 - 1


def chat_sequence(thread):
    return int(messages.get_item(Key={"thread": thread, "entry": "CHATSEQUENCE"}, ConsistentRead=True).get("Item", {}).get("sequence", 0))


def chat_user_rows(member):
    options = {"KeyConditionExpression": Key("thread").eq("U#" + member), "ConsistentRead": True}
    rows = []
    while True:
        page = messages.query(**options)
        rows.extend(page["Items"])
        if not page.get("LastEvaluatedKey"): return rows
        options["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def chat_unread_count(thread, member, profile, marker=None):
    marker = marker or {}
    through = int(marker.get("through", 0))
    # Historical messages predate read tracking. Only sequenced arrivals count.
    condition = Key("thread").eq(thread) & Key("entry").between("M#9" + str(through).zfill(19) + "#~", "M#9~")
    options = {"KeyConditionExpression": condition, "ConsistentRead": True, "Limit": 100,
               "ProjectionExpression": "#entry, authorId, #hidden, #sequence",
               "ExpressionAttributeNames": {"#entry": "entry", "#hidden": "hidden", "#sequence": "sequence"}}
    hidden = set(profile.get("ignoredUsers", ())) | set(profile.get("blockedUsers", ()))
    blocked = {}
    total = 0
    while True:
        page = messages.query(**options)
        for row in page["Items"]:
            author = row.get("authorId")
            if not author or author == member or row.get("hidden") or author in hidden: continue
            if row.get("sequence") is not None and int(row["sequence"]) <= through: continue
            if author not in blocked: blocked[author] = contact_blocked(member, author)
            if not blocked[author]: total += 1
        if not page.get("LastEvaluatedKey"): return total
        options["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def chat_unread_summary(member, profile, rows=None):
    rows = chat_user_rows(member) if rows is None else rows
    markers = {row["readThread"]: row for row in rows if row.get("readThread")}
    threads = set()
    hidden = set(profile.get("ignoredUsers", ())) | set(profile.get("blockedUsers", ()))
    for row in rows:
        parts = row.get("conversation", "").split(".")
        direct = len(parts) == 3 and parts[0] == "d" and parts[1:] == sorted([member, row.get("poet", "")])
        if direct and row.get("poet") and row["poet"] not in hidden and not contact_blocked(member, row["poet"]):
            peer = table.get_item(Key={"id": row["poet"]}, ConsistentRead=True).get("Item", {})
            if peer.get("verifiedAt") and not peer.get("deleting") and not peer.get("deleted"): threads.add(row["conversation"])
        if row.get("groupId"):
            group = group_item(row["groupId"])
            if group and not group.get("closed") and member in group.get("members", ()): threads.add("g." + row["groupId"])
    for thread in markers:
        parts = thread.split(".")
        if len(parts) == 2 and parts[0] == "r" and parts[1] in dict(OFFICIAL_ROOMS): threads.add(thread)
        elif len(parts) == 2 and parts[0] == "p" and POEM_ID.fullmatch(parts[1]):
            room = public_room(parts[1])
            if room and room.get("active"): threads.add(thread)
    counts = {thread: chat_unread_count(thread, member, profile, markers.get(thread)) for thread in sorted(threads)}
    return {"unreadCounts": counts, "unreadCount": sum(counts.values())}


def chat_mark_read(thread, member, profile, through, guards, reply):
    if type(through) is not int or not 0 <= through <= chat_sequence(thread):
        return reply(400, error="Reload the conversation before marking it read.")
    key = {"thread": "U#" + member, "entry": "READ#" + thread}
    try:
        transaction_client.transact_write_items(TransactItems=[
            active_condition(member, require_policy=True), *guards,
            {"Update": {"TableName": messages.name, "Key": typed_values(key),
                "UpdateExpression": "SET #through = :through, readThread = :thread",
                "ConditionExpression": "attribute_not_exists(#through) OR #through <= :through",
                "ExpressionAttributeNames": {"#through": "through"},
                "ExpressionAttributeValues": typed_values({":through": through, ":thread": thread})}},
        ])
    except ClientError as error:
        if error.response["Error"]["Code"] != "TransactionCanceledException": raise
        reasons = error.response.get("CancellationReasons", [])
        only_stale_marker = len(reasons) == len(guards) + 2 and reasons[-1].get("Code") == "ConditionalCheckFailed" and all(reason.get("Code") in (None, "None") for reason in reasons[:-1])
        current = messages.get_item(Key=key, ConsistentRead=True).get("Item", {})
        if not only_stale_marker or current.get("readThread") != thread or int(current.get("through", 0)) < through:
            return reply(409, error="Conversation access changed. Reload and try again.")
    marker = messages.get_item(Key=key, ConsistentRead=True).get("Item", {})
    return reply(200, saved=True, unreadCount=chat_unread_count(thread, member, profile, marker))
