"""Verified accounts can transfer Leaves and unlock profile styles."""
STYLE_CATALOG = {
    "parchment": {"kind": "banner", "name": "Parchment", "price": 50},
    "midnight-forest": {"kind": "banner", "name": "Midnight forest", "price": 150},
    "bookshelf": {"kind": "layout", "name": "Bookshelf", "price": 500},
    "creative-wall": {"kind": "layout", "name": "Creative wall", "price": 500},
}

MAX_LEAVES = 9_007_199_254_740_991


def profile_style(profile):
    result = {}
    for kind in ("banner", "layout"):
        selected = profile.get(kind, "")
        product = STYLE_CATALOG.get(selected)
        result[kind] = selected if product and product["kind"] == kind else "default"
    return result


def wallet_request(event, member, accounts, ledger, reply):
    route = event["requestContext"]["routeKey"]
    key = {"id": member}

    def account_item(owner):
        return accounts.get_item(Key={"id": owner}, ConsistentRead=True).get("Item", {})

    def wallet(profile):
        return {
            "leaves": int(profile.get("leaves", 0)),
            "owned": sorted(profile.get("ownedStyles", ())),
            **profile_style(profile),
        }

    profile = account_item(member)
    if route == "GET /account/wallet":
        recent = ledger.query(
            KeyConditionExpression=Key("memberId").eq(member) & Key("entry").begins_with("H#"),
            ConsistentRead=True, ScanIndexForward=False, Limit=20,
        )["Items"]
        history = [{
            "kind": item["kind"], "change": int(item["change"]), "label": item["label"],
            "createdAt": item["createdAt"],
        } for item in recent]
        return reply(200, **wallet(profile), catalog=[
            {"id": style, **product} for style, product in STYLE_CATALOG.items()
        ], history=history)

    if not profile.get("verifiedAt"):
        return reply(409, error="Verify your country to use your Leaves.")

    try:
        raw = event.get("body") or ""
        if len(raw) > 3000:
            raise ValueError()
        data = json.loads(raw)
        if not isinstance(data, dict):
            raise ValueError()
    except (ValueError, TypeError):
        return reply(400, error="Invalid wallet request.")

    if route == "PUT /account/wallet/style":
        kind, item = data.get("kind"), data.get("item")
        if kind not in ("banner", "layout") or not isinstance(item, str):
            return reply(400, error="Choose a profile style.")
        product = STYLE_CATALOG.get(item)
        if item != "default" and (not product or product["kind"] != kind):
            return reply(400, error="This style is unavailable.")
        condition = "attribute_exists(verifiedAt)"
        names = {"#style": kind}
        if item != "default":
            condition += " AND contains(#owned, :style)"
            names["#owned"] = "ownedStyles"
        try:
            accounts.update_item(
                Key=key, UpdateExpression="SET #style = :style",
                ConditionExpression=condition, ExpressionAttributeNames=names,
                ExpressionAttributeValues={":style": item},
            )
        except ClientError as error:
            if error.response["Error"]["Code"] != "ConditionalCheckFailedException":
                raise
            return reply(409, error="Unlock that style before applying it.")
        return reply(200, **wallet(account_item(member)))

    request_id = data.get("id")
    if not isinstance(request_id, str) or not POEM_ID.fullmatch(request_id):
        return reply(400, error="Invalid wallet request ID.")

    is_gift = route == "POST /account/wallet/gifts"
    if is_gift:
        target = data.get("recipient")
        amount = data.get("amount")
        if not isinstance(target, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", target) or target == member:
            return reply(400, error="Choose another poet to receive the gift.")
        if type(amount) is not int or not 1 <= amount <= MAX_LEAVES:
            return reply(400, error="Enter a positive whole number of Leaves.")
        signature = {"kind": "gift", "recipient": target, "amount": amount}
    else:
        item = data.get("item")
        product = STYLE_CATALOG.get(item) if isinstance(item, str) else None
        if not product:
            return reply(404, error="That style is unavailable.")
        amount = product["price"]
        signature = {"kind": "unlock", "item": item}

    receipt_key = {"memberId": member, "entry": "R#" + request_id}
    now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    history_key = "H#" + now + "#" + member + "#" + request_id
    serializer = TypeSerializer()

    def typed(fields):
        return {name: serializer.serialize(value) for name, value in fields.items()}

    def put_record(item):
        return {"Put": {
            "TableName": ledger.name, "Item": typed(item),
            "ConditionExpression": "attribute_not_exists(#entry)",
            "ExpressionAttributeNames": {"#entry": "entry"},
        }}

    debit = {
        "TableName": accounts.name, "Key": typed(key),
        "ConditionExpression": "attribute_exists(verifiedAt) AND #balance >= :amount",
        "UpdateExpression": "ADD #balance :debit",
        "ExpressionAttributeNames": {"#balance": "leaves"},
        "ExpressionAttributeValues": typed({":amount": amount, ":debit": -amount}),
    }
    if not is_gift:
        debit["ConditionExpression"] += " AND NOT contains(#owned, :item)"
        debit["UpdateExpression"] = "SET #style = :item ADD #balance :debit, #owned :items"
        debit["ExpressionAttributeNames"].update({"#owned": "ownedStyles", "#style": product["kind"]})
        debit["ExpressionAttributeValues"].update(typed({":item": item, ":items": {item}}))

    for attempt in range(4):
        current = account_item(member)
        receipt = ledger.get_item(Key=receipt_key, ConsistentRead=True).get("Item")
        if receipt:
            if not all(receipt.get(k) == value for k, value in signature.items()):
                return reply(409, error="This wallet request was already used.")
            return reply(200, **wallet(account_item(member)))

        if not is_gift and item in current.get("ownedStyles", ()):
            return reply(409, error="You already own that style.")
        if int(current.get("leaves", 0)) < amount:
            return reply(409, error="You don’t have enough Leaves.")

        entries = [put_record({**receipt_key, **signature})]
        if is_gift:
            if contact_blocked(member, target):
                return reply(403, error="Gifting is unavailable between these accounts.")
            destination = account_item(target)
            if not destination.get("verifiedAt"):
                return reply(404, error="This poet can’t receive gifts right now.")
            label = "Gift to " + (destination.get("name") or "Poetree member")
            entries.extend([
                {"Update": {
                    "TableName": accounts.name, "Key": typed({"id": target}),
                    "ConditionExpression": "attribute_exists(verifiedAt) AND (attribute_not_exists(#balance) OR #balance <= :ceiling)",
                    "UpdateExpression": "ADD #balance :amount",
                    "ExpressionAttributeNames": {"#balance": "leaves"},
                    "ExpressionAttributeValues": typed({":amount": amount, ":ceiling": MAX_LEAVES - amount}),
                }},
                put_record({"memberId": target, "entry": history_key, "kind": "gift-received",
                            "change": amount, "createdAt": now,
                            "label": "Gift from " + (current.get("name") or "Poetree member")}),
            ])
        else:
            label = product["name"]

        entries.extend([
            {"Update": debit},
            put_record({"memberId": member, "entry": history_key,
                        "kind": "gift-sent" if is_gift else "unlock", "change": -amount,
                        "createdAt": now, "label": label}),
        ])
        try:
            transaction_client.transact_write_items(TransactItems=entries)
            return reply(201, **wallet(account_item(member)))
        except ClientError as error:
            if error.response["Error"]["Code"] != "TransactionCanceledException":
                raise
            retryable = {None, "None", "ConditionalCheckFailed", "TransactionConflict", "ThrottlingError", "ProvisionedThroughputExceeded"}
            if any(reason.get("Code") not in retryable for reason in error.response.get("CancellationReasons", ())):
                raise
            sleep(0.025 * (2 ** attempt))

    return reply(409, error="The wallet update couldn’t be completed. Try again.")
