"""Private reports, server-owned moderator access and audited content visibility."""
REPORT_REASONS = ("harassment", "hate", "sexual", "violence", "spam", "copyright", "other")
REPORT_ENTRY = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z#[a-f0-9-]{36}")


def visible_poem_ids(rows):
    ids = list({row["id"] for row in rows})
    if not ids:
        return set()
    page = database.batch_get_item(RequestItems={poems.name: {"Keys": [{"id": value} for value in ids],
        "ConsistentRead": True, "ProjectionExpression": "id, #hidden", "ExpressionAttributeNames": {"#hidden": "hidden"}}})
    return {row["id"] for row in page["Responses"][poems.name] if not row.get("hidden")}


def moderation_target(kind, target, member=None):
    if not isinstance(target, dict):
        raise ValueError("Choose content to report.")
    if kind == "poem":
        content_id = target.get("id", "")
        if not isinstance(content_id, str) or not POEM_ID.fullmatch(content_id):
            raise ValueError("Choose a poem.")
        return poems, {"id": content_id}, {"id": content_id}
    entry = target.get("entry", "")
    if kind == "comment":
        poem_id = target.get("poemId", "")
        if not isinstance(poem_id, str) or not POEM_ID.fullmatch(poem_id) or not isinstance(entry, str) or not _COMMENT_KEY.fullmatch(entry):
            raise ValueError("Choose a public comment.")
        key = {"poemId": poem_id, "entry": entry}
        return engagement, key, key
    if kind != "message":
        raise ValueError("Choose a poem, comment or message.")
    thread = target.get("thread", "")
    if not isinstance(thread, str) or len(thread) > 270 or not isinstance(entry, str) or not entry.startswith("M#") or not (REPORT_ENTRY.fullmatch(entry[2:]) or re.fullmatch(r"9[0-9]{19}#[a-f0-9-]{36}", entry[2:])):
        raise ValueError("Choose a chat message.")
    parts = thread.split(".")
    allowed = False
    if len(parts) == 2 and parts[0] == "r":
        allowed = parts[1] in dict(OFFICIAL_ROOMS)
    elif len(parts) == 3 and parts[0] == "d":
        allowed = parts[1] < parts[2] and all(re.fullmatch(r"[A-Za-z0-9_-]{1,128}", value) for value in parts[1:]) and (member is None or member in parts[1:])
    elif len(parts) == 2 and parts[0] in ("g", "p") and POEM_ID.fullmatch(parts[1]):
        room = group_item(parts[1]) if parts[0] == "g" else public_room(parts[1])
        allowed = bool(room) and (member is None or (member in room.get("members", ()) if parts[0] == "g" else room.get("active")))
    if not allowed:
        raise PermissionError("You cannot report content from this conversation.")
    key = {"thread": thread, "entry": entry}
    return messages, key, key


def moderation_request(event, member, reply):
    route = event["requestContext"]["routeKey"]
    profile = table.get_item(Key={"id": member}, ConsistentRead=True).get("Item", {})
    admin = "/admin/" in route
    if admin and profile.get("moderator") is not True:
        return reply(403, error="Moderator access is required.")
    if not profile.get("verifiedAt"):
        return reply(409, error="Verify your country first.")
    if route == "GET /admin/reports":
        query = event.get("queryStringParameters") or {}
        status = query.get("status", "open")
        if status not in ("open", "hidden", "restored", "dismissed", "all"):
            return reply(400, error="Choose a report status.")
        options = {"KeyConditionExpression": Key("thread").eq("REPORTS"), "ConsistentRead": True,
                   "ScanIndexForward": False, "Limit": 20}
        if status != "all":
            options["FilterExpression"] = Attr("status").eq(status)
        cursor = query.get("cursor")
        if cursor:
            if not REPORT_ENTRY.fullmatch(cursor):
                return reply(400, error="Invalid report cursor.")
            options["ExclusiveStartKey"] = {"thread": "REPORTS", "entry": cursor}
        page = messages.query(**options)
        return reply(200, reports=[{k: row[k] for k in ("id", "kind", "reason", "status", "createdAt", "summary")} for row in page["Items"]],
                     cursor=(page.get("LastEvaluatedKey") or {}).get("entry"))
    serializer = TypeSerializer()
    typed = lambda value: {k: serializer.serialize(v) for k, v in value.items()}
    def put(item):
        return {"Put": {"TableName": messages.name, "Item": typed(item), "ConditionExpression": "attribute_not_exists(#e)", "ExpressionAttributeNames": {"#e": "entry"}}}
    if route.startswith("GET /admin/reports/"):
        report_id = (event.get("pathParameters") or {}).get("id", "")
        if not POEM_ID.fullmatch(report_id):
            return reply(404, error="Report unavailable.")
        report = messages.get_item(Key={"thread": "REPORT#" + report_id, "entry": "META"}, ConsistentRead=True).get("Item")
        if not report:
            return reply(404, error="Report unavailable.")
        if route.endswith("/image"):
            object_key = report["snapshot"].get("imageObject")
            if not object_key:
                return reply(404, error="Report image unavailable.")
            return reply(200, url=image_store.generate_presigned_url("get_object", Params={"Bucket": os.environ["CHAT_BUCKET"], "Key": object_key,
                "ResponseContentType": "image/jpeg", "ResponseContentDisposition": "inline"}, ExpiresIn=60))
        history = messages.query(KeyConditionExpression=Key("thread").eq("REPORT#" + report_id) & Key("entry").begins_with("A#"),
                                 ConsistentRead=True, ScanIndexForward=False, Limit=20)["Items"]
        snapshot = {k: v for k, v in report["snapshot"].items() if k != "imageObject"}
        public_report = {k: v for k, v in report.items() if k not in ("thread", "entry", "snapshot")}
        public_report["revision"] = int(report["revision"])
        return reply(200, report=public_report,
                     snapshot=snapshot, hasImage=bool(report["snapshot"].get("imageObject")),
                     history=[{k: v for k, v in row.items() if k not in ("thread", "entry")} for row in history])
    try:
        raw = event.get("body") or ""
        if len(raw) > 6000:
            raise ValueError()
        payload = json.loads(raw)
        if not isinstance(payload, dict):
            raise ValueError()
    except (ValueError, TypeError):
        return reply(400, error="Invalid report request.")
    now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    request_id = payload.get("id", "")
    if not isinstance(request_id, str) or not POEM_ID.fullmatch(request_id):
        return reply(400, error="Invalid report request ID.")
    if route == "POST /reports":
        kind, target = payload.get("kind"), payload.get("target")
        reason, details = payload.get("reason"), payload.get("details", "")
        if reason not in REPORT_REASONS or not isinstance(details, str) or len(details) > 1000:
            return reply(400, error="Choose a reason and use up to 1,000 characters for details.")
        try:
            store, target_key, target = moderation_target(kind, target, member)
        except ValueError as error:
            return reply(400, error=str(error))
        except PermissionError as error:
            return reply(403, error=str(error))
        identity = kind + "#" + json.dumps(target, sort_keys=True, separators=(",", ":"))
        own_thread = "REPORTER#" + member
        receipt_key = {"thread": own_thread, "entry": "REQUEST#" + request_id}
        receipt = messages.get_item(Key=receipt_key, ConsistentRead=True).get("Item")
        if receipt and receipt["identity"] != identity:
            return reply(409, error="This report request was already used.")
        previous = receipt or messages.get_item(Key={"thread": own_thread, "entry": "TARGET#" + identity}, ConsistentRead=True).get("Item")
        if previous:
            return reply(200, id=previous["reportId"], received=True)
        content = store.get_item(Key=target_key, ConsistentRead=True).get("Item")
        if not content or content.get("hidden"):
            return reply(404, error="Content unavailable.")
        author = table.get_item(Key={"id": content["authorId"]}, ConsistentRead=True).get("Item", {})
        if author.get("deleting") or author.get("deleted"):
            return reply(404, error="Content unavailable.")
        if kind == "comment":
            poem = poems.get_item(Key={"id": target["poemId"]}, ConsistentRead=True).get("Item")
            if not poem or poem.get("hidden"):
                return reply(404, error="Content unavailable.")
        snapshot = {k: content[k] for k in ("body", "title", "authorId", "authorName", "createdAt", "image") if k in content}
        if kind == "message" and content.get("image"):
            attachment = messages.get_item(Key={"thread": target["thread"], "entry": "A#" + content["image"]}, ConsistentRead=True).get("Item", {})
            if attachment.get("published"):
                snapshot["imageObject"] = attachment["object"]
        summary = content.get("title") or ("Chat message" if kind == "message" else "Public comment")
        report = {"thread": "REPORT#" + request_id, "entry": "META", "id": request_id, "kind": kind,
                  "target": target, "reason": reason, "details": details.strip(), "reporterId": member,
                  "reporterName": profile.get("name") or "Poetree member", "snapshot": snapshot,
                  "status": "open", "revision": 1, "createdAt": now, "queueEntry": now + "#" + request_id}
        directory = {"thread": "REPORTS", "entry": report["queueEntry"], "id": request_id, "kind": kind,
                     "reason": reason, "summary": summary, "status": "open", "createdAt": now}
        actions = [put(report), put(directory), put({**receipt_key, "identity": identity, "reportId": request_id}),
                   {"ConditionCheck": {"TableName": table.name, "Key": typed({"id": content["authorId"]}), "ConditionExpression": "attribute_exists(verifiedAt)"}},
                   put({"thread": own_thread, "entry": "TARGET#" + identity, "reportId": request_id}),
                   {"Update": {"TableName": messages.name, "Key": typed({"thread": "REPORTLIMIT#" + member, "entry": now[:10]}),
                    "UpdateExpression": "ADD #n :one", "ConditionExpression": "attribute_not_exists(#n) OR #n < :limit",
                    "ExpressionAttributeNames": {"#n": "count"}, "ExpressionAttributeValues": typed({":one": 1, ":limit": 10})}}]
        try:
            transaction_client.transact_write_items(TransactItems=actions)
        except ClientError as error:
            if error.response["Error"]["Code"] != "TransactionCanceledException":
                raise
            previous = messages.get_item(Key={"thread": own_thread, "entry": "TARGET#" + identity}, ConsistentRead=True).get("Item")
            if previous:
                return reply(200, id=previous["reportId"], received=True)
            return reply(409, error="You can send up to ten new reports per day. If a request is still saving, try again.")
        return reply(201, id=request_id, received=True)
    report_id = (event.get("pathParameters") or {}).get("id", "")
    if not POEM_ID.fullmatch(report_id):
        return reply(404, error="Report unavailable.")
    key = {"thread": "REPORT#" + report_id, "entry": "META"}
    report = messages.get_item(Key=key, ConsistentRead=True).get("Item")
    if not report:
        return reply(404, error="Report unavailable.")
    action, note = payload.get("action"), payload.get("note", "")
    if action not in ("hide", "restore", "dismiss") or not isinstance(note, str) or not 1 <= len(note.strip()) <= 1000:
        return reply(400, error="Choose an action and enter a review note up to 1,000 characters.")
    receipt_key = {"thread": key["thread"], "entry": "REQUEST#" + request_id}
    previous = messages.get_item(Key=receipt_key, ConsistentRead=True).get("Item")
    if previous:
        return reply(200, saved=True) if previous["action"] == action and previous["note"] == note.strip() else reply(409, error="This review request was already used.")
    if type(payload.get("revision")) is not int or payload["revision"] != int(report["revision"]):
        return reply(409, error="Another moderator updated this report. Reload before reviewing.")
    status = {"hide": "hidden", "restore": "restored", "dismiss": "dismissed"}[action]
    actions = [{"Update": {"TableName": messages.name, "Key": typed(key),
                "UpdateExpression": "SET #s = :status, revision = revision + :one, reviewedAt = :now, reviewedBy = :member",
                "ConditionExpression": "revision = :revision", "ExpressionAttributeNames": {"#s": "status"},
                "ExpressionAttributeValues": typed({":status": status, ":one": 1, ":revision": int(report["revision"]), ":now": now, ":member": member})}},
               {"Update": {"TableName": messages.name, "Key": typed({"thread": "REPORTS", "entry": report["queueEntry"]}),
                "UpdateExpression": "SET #s = :status", "ExpressionAttributeNames": {"#s": "status"}, "ExpressionAttributeValues": typed({":status": status})}},
               put({**receipt_key, "action": action, "note": note.strip()}),
               put({"thread": key["thread"], "entry": "A#" + now + "#" + request_id, "action": action, "note": note.strip(),
                    "moderatorId": member, "moderatorName": profile.get("name") or "Moderator", "createdAt": now})]
    # Role revocation is enforced again in the same transaction as the decision.
    actions.append({"ConditionCheck": {"TableName": table.name, "Key": typed({"id": member}),
                    "ConditionExpression": "moderator = :yes", "ExpressionAttributeValues": typed({":yes": True})}})
    if action != "dismiss":
        try:
            store, target_key, _ = moderation_target(report["kind"], report["target"])
        except (ValueError, PermissionError):
            return reply(404, error="Content unavailable. You can dismiss the report.")
        content = store.get_item(Key=target_key, ConsistentRead=True).get("Item")
        if not content:
            return reply(404, error="Content unavailable. You can dismiss the report.")
        before, hidden = bool(content.get("hidden")), action == "hide"
        if before != hidden:
            names = {"#h": "hidden", "#pk": "id" if report["kind"] == "poem" else "entry"}
            actions.append({"Update": {"TableName": store.name, "Key": typed(target_key),
                "UpdateExpression": "SET #h = :hidden", "ConditionExpression": "attribute_exists(#pk) AND (attribute_not_exists(#h) OR #h = :before)",
                "ExpressionAttributeNames": names, "ExpressionAttributeValues": typed({":hidden": hidden, ":before": before})}})
            if report["kind"] == "comment":
                # The parent can have been deleted; never recreate it while updating a count.
                parent = poems.get_item(Key={"id": report["target"]["poemId"]}, ConsistentRead=True).get("Item")
                if parent:
                    actions.append({"Update": {"TableName": poems.name, "Key": typed({"id": parent["id"]}),
                        "UpdateExpression": "ADD commentCount :delta", "ConditionExpression": "attribute_exists(id)" + (" AND commentCount >= :one" if hidden else ""),
                        "ExpressionAttributeValues": typed({":delta": -1, ":one": 1} if hidden else {":delta": 1})}})
            if report["kind"] == "message" and content.get("image"):
                actions.append({"Update": {"TableName": messages.name, "Key": typed({"thread": report["target"]["thread"], "entry": "A#" + content["image"]}),
                    "UpdateExpression": "SET #h = :hidden", "ConditionExpression": "attribute_exists(authorId)",
                    "ExpressionAttributeNames": {"#h": "hidden"}, "ExpressionAttributeValues": typed({":hidden": hidden})}})
        else:
            actions.append({"ConditionCheck": {"TableName": store.name, "Key": typed(target_key),
                "ConditionExpression": "attribute_exists(#pk) AND (attribute_not_exists(#h) OR #h = :before)",
                "ExpressionAttributeNames": {"#h": "hidden", "#pk": "id" if report["kind"] == "poem" else "entry"},
                "ExpressionAttributeValues": typed({":before": before})}})
    if report["kind"] == "message" and action != "dismiss":
        # A room owner cannot undo a site moderator's visibility decision.
        for operation in actions:
            kind = "Update" if "Update" in operation else "ConditionCheck"
            value = operation.get(kind)
            if value and value.get("TableName") == store.name and value.get("Key") == typed(target_key):
                if kind == "ConditionCheck":
                    operation["Update"] = operation.pop("ConditionCheck")
                    value["UpdateExpression"] = "SET #authority = :authority"
                else: value["UpdateExpression"] += ", #authority = :authority"
                value.setdefault("ExpressionAttributeNames", {})["#authority"] = "hiddenAuthority"
                value.setdefault("ExpressionAttributeValues", {}).update(typed({":authority": "site"}))
                break
    try:
        transaction_client.transact_write_items(TransactItems=actions)
    except ClientError as error:
        if error.response["Error"]["Code"] != "TransactionCanceledException":
            raise
        return reply(409, error="The report, content or your moderator access changed. Reload and try again.")
    return reply(200, saved=True)
