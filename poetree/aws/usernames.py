"""Case-insensitive public handles and permanent owner-bound aliases in the existing Messages table."""
USERNAME = re.compile(r"[a-z0-9][a-z0-9_]{1,22}[a-z0-9]")
RESERVED_USERNAMES = set("admin administrator moderator official poetree system support help account api assets src policies index home explore classics poems posts profiles usernames messages chat rooms groups competitions leaderboard settings login signup logout feedback privacy terms robots favicon netlify".split())


def normalized_username(value):
    if not isinstance(value, str): raise ValueError()
    value = value.strip().lower()
    if not USERNAME.fullmatch(value) or value in RESERVED_USERNAMES: raise ValueError()
    return value


def claim_username(event, member, reply, account_response):
    try:
        raw = event.get("body") or ""
        if len(raw) > 200: raise ValueError()
        username = normalized_username(json.loads(raw).get("username"))
    except (ValueError, TypeError, AttributeError):
        return reply(400, error="Use 3–24 letters, numbers or underscores, starting and ending with a letter or number. This name may be reserved.")
    profile = table.get_item(Key={"id": member}, ConsistentRead=True).get("Item", {})
    if not profile.get("verifiedAt"): return reply(409, error="Verify your country before choosing a username.")
    previous = profile.get("username")
    if previous == username: return account_response()
    try:
        update = {**active_condition(member)["ConditionCheck"], "UpdateExpression": "SET #username = :username"}
        update["ConditionExpression"] += " AND #username = :previous" if previous else " AND attribute_not_exists(#username)"
        if previous: update.setdefault("ExpressionAttributeValues", {}).update(typed_values({":previous": previous}))
        update.setdefault("ExpressionAttributeNames", {})["#username"] = "username"
        update.setdefault("ExpressionAttributeValues", {}).update(typed_values({":username": username}))
        policy_guard(update)
        transaction_client.transact_write_items(TransactItems=[
            {"Put": {"TableName": messages.name, "Item": typed_values({"thread": "USERNAMES", "entry": username, "owner": member}),
                "ConditionExpression": "attribute_not_exists(#e) OR #owner = :owner", "ExpressionAttributeNames": {"#e": "entry", "#owner": "owner"}, "ExpressionAttributeValues": typed_values({":owner": member})}},
            {"Update": update},
            {"Put": {"TableName": messages.name, "Item": typed_values(search_document("poets", {**profile, "id": member, "username": username}))}},
        ])
    except ClientError as error:
        if error.response["Error"]["Code"] != "TransactionCanceledException": raise
        current = table.get_item(Key={"id": member}, ConsistentRead=True).get("Item", {})
        if current.get("username") == username: return account_response()
        return reply(409, error="That username is unavailable. Choose another, and verify your country first if needed.")
    return account_response()


def username_profile(event, reply):
    try: username = normalized_username((event.get("pathParameters") or {}).get("username"))
    except ValueError: return reply(404, error="Profile unavailable.")
    reservation = messages.get_item(Key={"thread": "USERNAMES", "entry": username}, ConsistentRead=True).get("Item", {})
    owner = reservation.get("owner")
    if not owner: return reply(404, error="Profile unavailable.")
    profile = table.get_item(Key={"id": owner}, ConsistentRead=True).get("Item", {})
    if not profile.get("username"): return reply(404, error="Profile unavailable.")
    return public_profile_request({**event, "pathParameters": {"id": owner}}, reply)
