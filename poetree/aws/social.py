"""Following and contact preferences stored as versioned account pairs."""
def social_pair(first, second):
    members = sorted((first, second))
    key = {"memberId": "PAIR#" + members[0], "entry": members[1]}
    item = ledger.get_item(Key=key, ConsistentRead=True).get("Item", {})
    return key, item, members.index(first)


def social_state(first, second):
    _, item, side = social_pair(first, second)
    return {
        "following": bool(item.get("follow" + str(side))),
        "ignored": bool(item.get("ignore" + str(side))),
        "blocked": bool(item.get("block" + str(side))),
        "blockedByOther": bool(item.get("block" + str(1-side))),
    }


def contact_blocked(first, second):
    if first == second:
        return False
    if account_unavailable(table.get_item(Key={"id": second}, ConsistentRead=True).get("Item", {})):
        return True
    state = social_state(first, second)
    return state["blocked"] or state["blockedByOther"]


def social_request(event, member, reply):
    target = (event.get("pathParameters") or {}).get("id", "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", target) or target == member:
        return reply(400, error="Choose another poet.")
    target_profile = table.get_item(Key={"id": target}, ConsistentRead=True).get("Item", {})
    if not target_profile.get("verifiedAt"):
        return reply(404, error="Profile unavailable.")
    route = event["requestContext"]["routeKey"]
    if route.startswith("GET"):
        return reply(200, **social_state(member, target))
    profile = table.get_item(Key={"id": member}, ConsistentRead=True).get("Item", {})
    if not profile.get("verifiedAt"):
        return reply(409, error="Verify your country first.")
    try:
        data = json.loads(event.get("body") or "")
        action, enabled = data["action"], data["enabled"]
        if action not in ("follow", "ignore", "block") or type(enabled) is not bool:
            raise ValueError()
    except (ValueError, KeyError, TypeError):
        return reply(400, error="Choose a valid account control.")
    serializer = TypeSerializer()
    typed = lambda values: {k: serializer.serialize(v) for k, v in values.items()}
    for attempt in range(5):
        key, previous, side = social_pair(member, target)
        updated = dict(previous)
        updated.update(key)
        updated[action + str(side)] = enabled
        if action == "follow" and enabled and (previous.get("block0") or previous.get("block1")):
            return reply(403, error="Following is unavailable between these accounts.")
        if action == "block" and enabled:
            updated["follow0"] = updated["follow1"] = False
        version = int(previous.get("version", 0))
        updated["version"] = version + 1
        put = {"TableName": ledger.name, "Item": typed(updated),
               "ConditionExpression": "#v = :v" if version else "attribute_not_exists(#v)",
               "ExpressionAttributeNames": {"#v": "version"}}
        if version:
            put["ExpressionAttributeValues"] = typed({":v": version})
        changes = [dict() for _ in range(2)]
        for n in (0, 1):
            delta = int(bool(updated.get("follow"+str(n)))) - int(bool(previous.get("follow"+str(n))))
            if delta:
                changes[n]["followingCount"] = delta
                changes[1-n]["followerCount"] = delta
        members = sorted((member, target))
        actions = [{"Put": put}]
        for n, counters in enumerate(changes):
            if not counters:
                continue
            names = {f"#c{i}": field for i, field in enumerate(counters)}
            values = {f":d{i}": value for i, value in enumerate(counters.values())}
            update = {"TableName": table.name, "Key": typed({"id": members[n]}),
                "UpdateExpression": "ADD " + ", ".join(f"#c{i} :d{i}" for i in range(len(counters))),
                "ExpressionAttributeNames": names, "ExpressionAttributeValues": typed(values),
                "ConditionExpression": "attribute_exists(verifiedAt)"}
            delta = int(bool(updated.get("follow"+str(n)))) - int(bool(previous.get("follow"+str(n))))
            if delta:
                update["UpdateExpression"] += ", #following :target" if delta > 0 else " DELETE #following :target"
                names["#following"] = "followingUsers"
                update["ExpressionAttributeValues"][":target"] = serializer.serialize({members[1-n]})
            actions.append({"Update": update})
        # The personal filter list changes in the same transaction as the pair.
        if action in ("ignore", "block"):
            field = "ignoredUsers" if action == "ignore" else "blockedUsers"
            own = next((a["Update"] for a in actions if "Update" in a and a["Update"]["Key"]["id"]["S"] == member), None)
            expression = ("ADD" if enabled else "DELETE") + " #filter :filter"
            if own:
                if enabled:
                    # Block may already delete follows, so place its ADD operand before DELETE.
                    own["UpdateExpression"] = own["UpdateExpression"].replace(" DELETE ", ", #filter :filter DELETE ") if " DELETE " in own["UpdateExpression"] else own["UpdateExpression"] + ", #filter :filter"
                else:
                    own["UpdateExpression"] += " DELETE #filter :filter"
                own["ExpressionAttributeNames"]["#filter"] = field
                own["ExpressionAttributeValues"][":filter"] = serializer.serialize({target})
            else:
                actions.append({"Update": {"TableName": table.name, "Key": typed({"id": member}),
                    "UpdateExpression": expression, "ExpressionAttributeNames": {"#filter": field},
                    "ConditionExpression": "attribute_exists(verifiedAt)",
                    "ExpressionAttributeValues": typed({":filter": {target}})}})
        try:
            if not any("Update" in action and action["Update"]["TableName"] == table.name and action["Update"]["Key"]["id"]["S"] == member for action in actions):
                actions.append(active_condition(member))
            if not any("Update" in action and action["Update"]["TableName"] == table.name and action["Update"]["Key"]["id"]["S"] == target for action in actions):
                actions.append(active_condition(target))
            transaction_client.transact_write_items(TransactItems=actions)
            return reply(200, **social_state(member, target))
        except ClientError as error:
            if error.response["Error"]["Code"] != "TransactionCanceledException":
                raise
            sleep(.03 * (2 ** attempt))
    return reply(409, error="Account preferences couldn’t be saved. Try again.")
