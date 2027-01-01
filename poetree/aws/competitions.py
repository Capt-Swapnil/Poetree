"""Leaves-funded poetry competitions with free entries and atomic awards."""
HOST_FEE = 300


def competition_public(item):
    result = {key: item[key] for key in ("id", "name", "description", "hostId", "hostName", "deadline",
        "prize", "state", "entryCount", "createdAt", "winners") if key in item}
    for field in ("prize", "entryCount"):
        if field in result:
            result[field] = int(result[field])
    if "winners" in result:
        result["winners"] = [{"authorId": w["authorId"], "amount": int(w["amount"])} for w in result["winners"]]
    return result


def competition_request(event, member, reply):
    route = event["requestContext"]["routeKey"]
    contests = messages
    serializer = TypeSerializer()
    typed = lambda values: {k: serializer.serialize(v) for k, v in values.items()}
    now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    contest_id = (event.get("pathParameters") or {}).get("id")
    cursor = (event.get("queryStringParameters") or {}).get("cursor")

    def transact(actions):
        try:
            transaction_client.transact_write_items(TransactItems=actions)
            return True
        except ClientError as error:
            if error.response["Error"]["Code"] != "TransactionCanceledException":
                raise
            return False

    def put(item, absent=False):
        operation = {"TableName": contests.name, "Item": typed(item)}
        if absent:
            operation.update(ConditionExpression="attribute_not_exists(#e)", ExpressionAttributeNames={"#e": "entry"})
        return {"Put": operation}

    def history(owner, label, change, suffix):
        return {"Put": {"TableName": ledger.name, "Item": typed({
            "memberId": owner, "entry": "H#" + now + "#COMP#" + contest_id + "#" + suffix,
            "kind": "competition", "createdAt": now, "label": label, "change": change,
        })}}

    if route == "GET /competitions":
        options = {"KeyConditionExpression": Key("thread").eq("COMPETITIONS"),
                   "ConsistentRead": True, "ScanIndexForward": False, "Limit": 15}
        if cursor:
            if not re.fullmatch(r"C#\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z#[a-f0-9-]{36}", cursor):
                return reply(400, error="Invalid competition cursor.")
            options["ExclusiveStartKey"] = {"thread": "COMPETITIONS", "entry": cursor}
        result = contests.query(**options)
        return reply(200, competitions=[competition_public(row) for row in result["Items"]],
                     cursor=(result.get("LastEvaluatedKey") or {}).get("entry"), hostingFee=HOST_FEE)

    if event["requestContext"]["http"]["method"] == "POST":
        try:
            raw = event.get("body") or ""
            if len(raw) > 10000:
                raise ValueError()
            payload = json.loads(raw)
            if not isinstance(payload, dict):
                raise ValueError()
        except (ValueError, TypeError):
            return reply(400, error="Invalid competition request.")

    if route == "POST /competitions":
        contest_id, name, description = payload.get("id"), payload.get("name"), payload.get("description", "")
        deadline, prize = payload.get("deadline"), payload.get("prize")
        if not isinstance(contest_id, str) or not POEM_ID.fullmatch(contest_id):
            return reply(400, error="Invalid competition ID.")
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 80 or not isinstance(description, str) or len(description) > 1600:
            return reply(400, error="Enter a competition title and a description up to 1,600 characters.")
        if type(prize) is not int or not 1 <= prize <= 1000000:
            return reply(400, error="Choose a prize pool from 1 to 1,000,000 Leaves.")
        try:
            end = datetime.fromisoformat(deadline.replace("Z", "+00:00"))
            if not DATE.fullmatch(deadline) or not 300 <= (end - datetime.now(timezone.utc)).total_seconds() <= 90*86400:
                raise ValueError()
        except (ValueError, TypeError, AttributeError):
            return reply(400, error="Choose a deadline from five minutes to 90 days from now.")
        previous = contests.get_item(Key={"thread": "COMP#" + contest_id, "entry": "META"}, ConsistentRead=True).get("Item")
        if previous:
            same = previous["hostId"] == member and all(previous[key] == value for key, value in
                (("name", name.strip()), ("description", description.strip()), ("deadline", deadline), ("prize", prize)))
            return reply(200, competition=competition_public(previous)) if same else reply(409, error="This hosting request was already used.")
        profile = table.get_item(Key={"id": member}, ConsistentRead=True).get("Item", {})
        if not profile.get("verifiedAt"):
            return reply(409, error="Verify your country first.")
        item = {"thread": "COMP#" + contest_id, "entry": "META", "id": contest_id,
                "name": name.strip(), "description": description.strip(), "hostId": member,
                "hostName": profile.get("name") or "Poetree member", "deadline": deadline, "prize": prize,
                "state": "open", "createdAt": now, "directory": "C#" + now + "#" + contest_id, "entryCount": 0}
        directory = {**item, "thread": "COMPETITIONS", "entry": item["directory"]}
        debit = {"Update": {"TableName": table.name, "Key": typed({"id": member}),
            "UpdateExpression": "ADD #balance :debit", "ConditionExpression": "attribute_exists(verifiedAt) AND #balance >= :cost",
            "ExpressionAttributeNames": {"#balance": "leaves"},
            "ExpressionAttributeValues": typed({":debit": -(HOST_FEE+prize), ":cost": HOST_FEE+prize})}}
        if not transact([put(item, True), put(directory, True), debit,
                         history(member, "Host " + name.strip() + " (fee and prize pool)", -(HOST_FEE+prize), "host")]):
            return reply(409, error="Check your Leaves balance and retry. Hosting requires 300 Leaves plus the prize pool.")
        return reply(201, competition=competition_public(item))

    if not isinstance(contest_id, str) or not POEM_ID.fullmatch(contest_id):
        return reply(404, error="Competition unavailable.")
    key = {"thread": "COMP#" + contest_id, "entry": "META"}
    item = contests.get_item(Key=key, ConsistentRead=True).get("Item")
    if not item:
        return reply(404, error="Competition unavailable.")
    if route == "GET /competitions/{id}":
        return reply(200, competition=competition_public(item), hostingFee=HOST_FEE)
    if route == "GET /competitions/{id}/entries":
        options = {"KeyConditionExpression": Key("thread").eq(key["thread"]) & Key("entry").begins_with("E#"),
                   "ConsistentRead": True, "Limit": 20}
        if cursor:
            if not re.fullmatch(r"E#[A-Za-z0-9_-]{1,128}", cursor):
                return reply(400, error="Invalid entry cursor.")
            options["ExclusiveStartKey"] = {"thread": key["thread"], "entry": cursor}
        result = contests.query(**options)
        return reply(200, entries=[{k:v for k,v in row.items() if k not in ("thread", "entry")} for row in result["Items"]
                                  if not poems.get_item(Key={"id": row["poemId"]}, ConsistentRead=True).get("Item", {}).get("hidden")],
                     cursor=(result.get("LastEvaluatedKey") or {}).get("entry"))

    def state_condition():
        return {"TableName": contests.name, "Key": typed(key), "UpdateExpression": "SET #s = :done",
                "ConditionExpression": "#s = :open", "ExpressionAttributeNames": {"#s": "state"},
                "ExpressionAttributeValues": typed({":done": "awarded", ":open": "open"})}

    if route == "POST /competitions/{id}/entries":
        profile = table.get_item(Key={"id": member}, ConsistentRead=True).get("Item", {})
        if not profile.get("verifiedAt") or member == item["hostId"] or contact_blocked(member, item["hostId"]):
            return reply(403, error="Entry is unavailable for this account.")
        poem_id = payload.get("poemId")
        if not isinstance(poem_id, str) or not POEM_ID.fullmatch(poem_id):
            return reply(400, error="Choose one of your published poems.")
        poem = poems.get_item(Key={"id": poem_id}, ConsistentRead=True).get("Item")
        if not poem or poem.get("hidden") or poem.get("kind") == "post" or poem["authorId"] != member:
            return reply(403, error="Submit a poem you published.")
        entry_key = {"thread": key["thread"], "entry": "E#" + member}
        existing = contests.get_item(Key=entry_key, ConsistentRead=True).get("Item")
        if existing:
            return reply(200, submitted=True) if existing["poemId"] == poem_id else reply(409, error="You already entered a poem.")
        entry = {**entry_key, "authorId": member, "authorName": profile.get("name") or "Poetree member",
                 "poemId": poem_id, "title": poem["title"], "body": poem["body"], "language": poem["language"], "submittedAt": now}
        updates = []
        for target in (key, {"thread": "COMPETITIONS", "entry": item["directory"]}):
            updates.append({"Update": {"TableName": contests.name, "Key": typed(target),
                "UpdateExpression": "ADD entryCount :one", "ConditionExpression": "#s = :open AND deadline >= :now",
                "ExpressionAttributeNames": {"#s": "state"},
                "ExpressionAttributeValues": typed({":one": 1, ":open": "open", ":now": now})}})
        xp = {"Update":{"TableName":table.name,"Key":typed({"id":member}),
                        "UpdateExpression":"ADD xp :xp","ConditionExpression":"attribute_exists(verifiedAt)","ExpressionAttributeValues":typed({":xp":20})}}
        visible_poem = {"ConditionCheck": {"TableName": poems.name, "Key": typed({"id": poem_id}),
            "ConditionExpression": "attribute_exists(id) AND (attribute_not_exists(#hidden) OR #hidden = :no)",
            "ExpressionAttributeNames": {"#hidden": "hidden"},
            "ExpressionAttributeValues": typed({":no": False})}}
        if not transact([put(entry, True), *updates, xp, visible_poem, active_condition(item["hostId"])]):
            return reply(409, error="Entries are closed or this entry was already submitted.")
        return reply(201, submitted=True)

    if member != item["hostId"]:
        return reply(403, error="Only the host can award or cancel this competition.")
    if route == "POST /competitions/{id}/cancel":
        if item["state"] == "cancelled":
            return reply(200, saved=True)
        if item["state"] != "open":
            return reply(409, error="This competition is already final.")
        updated = {**item, "state": "cancelled"}
        state = state_condition()
        state["ExpressionAttributeValues"][":done"] = serializer.serialize("cancelled")
        refund = {"Update": {"TableName": table.name, "Key": typed({"id": member}),
            "UpdateExpression": "ADD #b :pool", "ConditionExpression":"attribute_exists(verifiedAt)", "ExpressionAttributeNames": {"#b": "leaves"},
            "ExpressionAttributeValues": typed({":pool": int(item["prize"])})}}
        if not transact([{"Update": state}, put({**updated, "thread": "COMPETITIONS", "entry": item["directory"]}),
                         refund, history(member, "Prize pool refunded: " + item["name"], int(item["prize"]), "refund")]):
            return reply(409, error="Competition changed. Try again.")
        return reply(200, saved=True)

    winners = payload.get("winners")
    if not isinstance(winners, list) or not 1 <= len(winners) <= 3:
        return reply(400, error="Choose from one to three winning entries.")
    if any(not isinstance(winner, dict) or not isinstance(winner.get("authorId"), str)
           or type(winner.get("amount")) is not int or winner["amount"] < 1 for winner in winners):
        return reply(400, error="Enter a positive whole Leaves amount for each winner.")
    if len({w["authorId"] for w in winners}) != len(winners) or sum(w["amount"] for w in winners) != item["prize"]:
        return reply(400, error="Winner awards must add up to the full prize pool.")
    if item["state"] != "open":
        return reply(200, saved=True) if item.get("winners") == winners else reply(409, error="This competition is already final.")
    actions = []
    actions.append(active_condition(member))
    for winner in winners:
        entry = contests.get_item(Key={"thread":key["thread"], "entry":"E#"+winner["authorId"]}, ConsistentRead=True).get("Item")
        if not entry:
            return reply(400, error="Choose winners from the submitted entries.")
        actions.extend([
            {"Update": {"TableName": table.name, "Key": typed({"id":winner["authorId"]}),
                "UpdateExpression":"ADD #b :award, xp :xp", "ConditionExpression":"attribute_exists(verifiedAt) AND (attribute_not_exists(#b) OR #b <= :max)",
                "ExpressionAttributeNames":{"#b":"leaves"},
                "ExpressionAttributeValues":typed({":award":winner["amount"],":max":MAX_LEAVES-winner["amount"],":xp":100})}},
            history(winner["authorId"], "Prize: "+item["name"], winner["amount"], "award"),
        ])
    final = state_condition()
    final["UpdateExpression"] += ", winners = :winners"
    final["ExpressionAttributeValues"][":winners"] = serializer.serialize(winners)
    actions.extend([{"Update":final},put({**item,"thread":"COMPETITIONS","entry":item["directory"],"state":"awarded","winners":winners})])
    if not transact(actions):
        return reply(409,error="Awards couldn’t be completed. Refresh and try again.")
    return reply(200,saved=True)
