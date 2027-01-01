"""Checkpointed account erasure using the existing message stream and Lambda."""
import hashlib

DELETION_PHASES = ("evidence", "poems", "engagement", "messages", "relationships", "notifications", "finish")


def deletion_job(member, username, phase, cursor=None):
    digest = hashlib.sha256(json.dumps(cursor or {}, sort_keys=True).encode()).hexdigest()[:24]
    job = {"thread": "DELETEJOBS", "entry": member + "#" + phase + "#" + digest,
           "member": member, "username": username, "phase": phase, "processed": False}
    if cursor:
        job["cursor"] = cursor
    return job


def deletion_transaction(actions):
    try:
        transaction_client.transact_write_items(TransactItems=actions)
        return True
    except ClientError as error:
        if error.response["Error"]["Code"] != "TransactionCanceledException":
            raise
        return False


def deleting_marker(member, poem_id):
    return bool(messages.get_item(Key={"thread": "DELETEDPOEMS#" + member, "entry": poem_id}, ConsistentRead=True).get("Item"))


def deletion_remove_engagement(row, member):
    entry, poem_id = row["entry"], row["poemId"]
    own = row.get("authorId") == member or entry in ("L#" + member, "E#" + member, "PUBLISH#" + member) or entry.startswith("R#" + member + "#")
    if not own and not deleting_marker(member, poem_id):
        return
    if entry == "PUBLISH#" + member:
        existing = poems.get_item(Key={"id": poem_id}, ConsistentRead=True).get("Item")
        if not existing or existing.get("authorId") == member:
            messages.put_item(Item={"thread": "DELETEDPOEMS#" + member, "entry": poem_id})
    for _ in range(5):
        current = engagement.get_item(Key={"poemId": poem_id, "entry": entry}, ConsistentRead=True).get("Item")
        if not current:
            return
        parent = poems.get_item(Key={"id": poem_id}, ConsistentRead=True).get("Item")
        action = {"Delete": {"TableName": engagement.name, "Key": typed_values({"poemId": poem_id, "entry": entry}),
                  "ConditionExpression": "attribute_exists(#e)", "ExpressionAttributeNames": {"#e": "entry"}}}
        actions = [action]
        field = "likeCount" if entry == "L#" + member else "commentCount" if current.get("authorId") == member and entry.startswith("C#") and not current.get("hidden") else None
        if parent and field and int(parent.get(field, 0)) > 0:
            before = int(parent[field])
            actions.append({"Update": {"TableName": poems.name, "Key": typed_values({"id": poem_id}),
                "UpdateExpression": "ADD #counter :minus", "ConditionExpression": "#counter = :before",
                "ExpressionAttributeNames": {"#counter": field}, "ExpressionAttributeValues": typed_values({":minus": -1, ":before": before})}})
            if field == "likeCount" and parent.get("kind") not in ("classic", "post"):
                actions.append({"Delete": {"TableName": messages.name, "Key": typed_values(ranking_key(poem_id, before))}})
                if before > 1:
                    actions.append({"Put": {"TableName": messages.name, "Item": typed_values(ranking_record(parent, before - 1))}})
        if deletion_transaction(actions):
            return
    raise RuntimeError("Engagement changed during account deletion; retrying.")


def deletion_remove_pair(row, member):
    low, high = row["memberId"][5:], row["entry"]
    if member not in (low, high):
        return
    key = {"memberId": row["memberId"], "entry": high}
    for _ in range(5):
        pair = ledger.get_item(Key=key, ConsistentRead=True).get("Item")
        if not pair:
            return
        side = 0 if low == member else 1
        other = high if side == 0 else low
        profile = table.get_item(Key={"id": other}, ConsistentRead=True).get("Item", {})
        actions = [{"Delete": {"TableName": ledger.name, "Key": typed_values(key), "ConditionExpression": "#v = :v",
                   "ExpressionAttributeNames": {"#v": "version"}, "ExpressionAttributeValues": typed_values({":v": int(pair["version"])})}}]
        if profile.get("verifiedAt"):
            counters = {}
            if pair.get("follow" + str(side)) and int(profile.get("followerCount", 0)) > 0:
                counters["followerCount"] = -1
            if pair.get("follow" + str(1 - side)) and int(profile.get("followingCount", 0)) > 0:
                counters["followingCount"] = -1
            expression = ""
            names, values = {}, {":member": {member}}
            if counters:
                names = {"#c" + str(i): field for i, field in enumerate(counters)}
                values.update({":d" + str(i): delta for i, delta in enumerate(counters.values())})
                expression = "ADD " + ", ".join("#c" + str(i) + " :d" + str(i) for i in range(len(counters))) + " "
            expression += "DELETE followingUsers :member, ignoredUsers :member, blockedUsers :member"
            operation = {"TableName": table.name, "Key": typed_values({"id": other}), "UpdateExpression": expression,
                         "ConditionExpression": "attribute_exists(verifiedAt)", "ExpressionAttributeValues": typed_values(values)}
            if names:
                operation["ExpressionAttributeNames"] = names
            actions.append({"Update": operation})
        if deletion_transaction(actions):
            return
    raise RuntimeError("Relationship changed during account deletion; retrying.")


def deletion_close_competition(item, member):
    current = messages.get_item(Key={"thread": item["thread"], "entry": "META"}, ConsistentRead=True).get("Item")
    if not current or current.get("hostId") != member:
        return
    updated = {**current, "hostName": "Deleted poet", "name": "Competition by a deleted poet", "description": ""}
    actions = []
    if current["state"] == "open":
        updated["state"] = "cancelled"
        actions.append({"Update": {"TableName": table.name, "Key": typed_values({"id": member}),
            "UpdateExpression": "ADD leaves :pool", "ConditionExpression": "deleting = :yes",
            "ExpressionAttributeValues": typed_values({":pool": int(current["prize"]), ":yes": True})}})
        actions.append({"Put": {"TableName": ledger.name, "Item": typed_values({"memberId": member,
            "entry": "H#" + current["createdAt"] + "#DELETE-COMP#" + current["id"], "kind": "competition",
            "label": "Prize pool cancelled with account deletion", "change": int(current["prize"]),
            "createdAt": datetime.now(timezone.utc).isoformat()})}})
    actions.extend([
        {"Put": {"TableName": messages.name, "Item": typed_values(updated), "ConditionExpression": "#s = :state AND entryCount = :count",
         "ExpressionAttributeNames": {"#s": "state"}, "ExpressionAttributeValues": typed_values({":state": current["state"], ":count": int(current.get("entryCount", 0))})}},
        {"Put": {"TableName": messages.name, "Item": typed_values({**updated, "thread": "COMPETITIONS", "entry": current["directory"]})}},
    ])
    if not deletion_transaction(actions):
        raise RuntimeError("Competition changed during account deletion; retrying.")


def deletion_remove_entry(row):
    key = {"thread": row["thread"], "entry": row["entry"]}
    if not messages.get_item(Key=key, ConsistentRead=True).get("Item"):
        return
    parent = messages.get_item(Key={"thread": row["thread"], "entry": "META"}, ConsistentRead=True).get("Item")
    actions = [{"Delete": {"TableName": messages.name, "Key": typed_values(key), "ConditionExpression": "attribute_exists(#e)", "ExpressionAttributeNames": {"#e": "entry"}}}]
    if parent and int(parent.get("entryCount", 0)) > 0:
        for target in ({"thread": row["thread"], "entry": "META"}, {"thread": "COMPETITIONS", "entry": parent["directory"]}):
            actions.append({"Update": {"TableName": messages.name, "Key": typed_values(target), "UpdateExpression": "ADD entryCount :minus",
                "ConditionExpression": "entryCount > :zero", "ExpressionAttributeValues": typed_values({":minus": -1, ":zero": 0})}})
    if not deletion_transaction(actions) and messages.get_item(Key=key, ConsistentRead=True).get("Item"):
        raise RuntimeError("Competition entry changed during account deletion; retrying.")


def deletion_message(row, member):
    thread, entry = row["thread"], row["entry"]
    key = {"thread": thread, "entry": entry}
    if thread.startswith("COMP#") and entry == "META" and row.get("hostId") == member:
        deletion_close_competition(row, member)
        return
    if thread.startswith("COMP#") and entry.startswith("E#") and row.get("authorId") == member:
        deletion_remove_entry(row)
        return
    if entry == "META" and thread.startswith(("g.", "p.")):
        if row.get("owner") == member:
            if thread.startswith("p."):
                messages.update_item(Key=key, UpdateExpression="SET active = :no, #owner = :owner, #name = :name",
                    ExpressionAttributeNames={"#owner": "owner", "#name": "name"}, ExpressionAttributeValues={":no": False, ":owner": "deleted", ":name": "Closed room"})
                messages.delete_item(Key={"thread": "PUBLICROOMS", "entry": thread[2:]})
            else:
                messages.update_item(Key=key, UpdateExpression="SET closed = :yes, #owner = :owner, #name = :name, #v = #v + :one REMOVE members, invited",
                    ExpressionAttributeNames={"#owner": "owner", "#name": "name", "#v": "version"},
                    ExpressionAttributeValues={":yes": True, ":owner": "deleted", ":name": "Closed group", ":one": 1})
        elif thread.startswith("g.") and (member in row.get("members", ()) or member in row.get("invited", ())):
            messages.update_item(Key=key, UpdateExpression="SET #v = #v + :one DELETE members :member, invited :member",
                ExpressionAttributeNames={"#v": "version"}, ExpressionAttributeValues={":one": 1, ":member": {member}})
        return
    if thread.startswith("REPORT#") and (row.get("reporterId") == member or row.get("moderatorId") == member):
        field = "reporterName" if row.get("reporterId") == member else "moderatorName"
        messages.update_item(Key=key, UpdateExpression="SET #n = :name", ExpressionAttributeNames={"#n": field}, ExpressionAttributeValues={":name": "Deleted poet"})
        return
    remove = thread == "U#" + member or (thread.startswith("U#") and row.get("poet") == member) or row.get("authorId") == member
    remove = remove or thread == "SEARCH#POETS" and entry == member
    remove = remove or thread == "SEARCH#POEMS" and deleting_marker(member, row["id"])
    remove = remove or thread in ("REPORTER#" + member, "REPORTLIMIT#" + member, "POLICYACCEPT#" + member)
    if remove:
        if row.get("object"):
            retained = messages.get_item(Key={"thread": "DELETIONEVIDENCE#" + member, "entry": row["object"]}, ConsistentRead=True).get("Item")
            if not retained:
                image_store.delete_object(Bucket=os.environ["CHAT_BUCKET"], Key=row["object"])
        messages.delete_item(Key=key)


def deletion_step(job):
    current = messages.get_item(Key={"thread": "DELETEJOBS", "entry": job["entry"]}, ConsistentRead=True).get("Item", {})
    profile = table.get_item(Key={"id": job["member"]}, ConsistentRead=True).get("Item", {})
    if current.get("processed") or not profile.get("deleting") or profile.get("deletionJob") != job["entry"]:
        return
    member, phase = job["member"], job["phase"]
    if phase == "evidence" and not job.get("cursor"):
        try:
            cognito.admin_disable_user(UserPoolId=os.environ["USER_POOL_ID"], Username=job["username"])
        except ClientError as error:
            if error.response["Error"]["Code"] != "UserNotFoundException":
                raise
    if phase == "finish":
        try:
            cognito.admin_delete_user(UserPoolId=os.environ["USER_POOL_ID"], Username=job["username"])
        except ClientError as error:
            if error.response["Error"]["Code"] != "UserNotFoundException":
                raise
        finished = deletion_transaction([
            {"Put": {"TableName": table.name, "Item": typed_values({"id": member, "deleted": True, "deletedAt": datetime.now(timezone.utc).isoformat()}),
                "ConditionExpression": "deletionJob = :job", "ExpressionAttributeValues": typed_values({":job": job["entry"]})}},
            {"Update": {"TableName": messages.name, "Key": typed_values({"thread": "DELETEJOBS", "entry": job["entry"]}),
                "UpdateExpression": "SET #processed = :yes REMOVE username", "ExpressionAttributeNames": {"#processed": "processed"}, "ExpressionAttributeValues": typed_values({":yes": True})}},
        ])
        if not finished:
            latest = table.get_item(Key={"id": member}, ConsistentRead=True).get("Item", {})
            if latest.get("deletionJob") == job["entry"]:
                raise RuntimeError("Account deletion completion must be retried.")
        return
    store = {"evidence": messages, "poems": poems, "engagement": engagement, "messages": messages, "relationships": ledger, "notifications": notifications}[phase]
    options = {"Limit": 20, "ConsistentRead": True}
    if job.get("cursor"):
        options["ExclusiveStartKey"] = job["cursor"]
    if phase == "evidence": options["FilterExpression"] = Attr("thread").begins_with("REPORT#") & Attr("entry").eq("META")
    if phase == "poems": options["FilterExpression"] = Attr("authorId").eq(member)
    if phase == "relationships": options["FilterExpression"] = Attr("memberId").begins_with("PAIR#")
    if phase == "notifications": options["FilterExpression"] = Attr("recipient").eq(member) | Attr("actorId").eq(member)
    page = store.scan(**options)
    for row in page["Items"]:
        if phase == "evidence":
            snapshot = row.get("snapshot", {})
            if snapshot.get("authorId") == member and snapshot.get("imageObject"):
                messages.put_item(Item={"thread": "DELETIONEVIDENCE#" + member, "entry": snapshot["imageObject"]})
        elif phase == "poems":
            marker = {"thread": "DELETEDPOEMS#" + member, "entry": row["id"]}
            actions = [{"Put": {"TableName": messages.name, "Item": typed_values(marker)}},
                       {"Delete": {"TableName": poems.name, "Key": typed_values({"id": row["id"]}), "ConditionExpression": "authorId = :member", "ExpressionAttributeValues": typed_values({":member": member})}},
                       {"Put": {"TableName": messages.name, "Item": typed_values({"thread": "POEMIDS", "entry": row["id"], "reserved": True})}},
                       {"Delete": {"TableName": messages.name, "Key": typed_values({"thread": "SEARCH#POEMS", "entry": row["chronology"]})}}]
            if int(row.get("likeCount", 0)):
                actions.append({"Delete": {"TableName": messages.name, "Key": typed_values(ranking_key(row["id"], int(row["likeCount"])))}})
            if not deletion_transaction(actions): raise RuntimeError("Poem deletion must be retried.")
        elif phase == "engagement": deletion_remove_engagement(row, member)
        elif phase == "messages": deletion_message(row, member)
        elif phase == "relationships": deletion_remove_pair(row, member)
        else: notifications.delete_item(Key={"recipient": row["recipient"], "entry": row["entry"]})
    cursor = page.get("LastEvaluatedKey")
    next_phase = phase if cursor else DELETION_PHASES[DELETION_PHASES.index(phase) + 1]
    next_job = deletion_job(member, job["username"], next_phase, cursor)
    actions = [
        {"Put": {"TableName": messages.name, "Item": typed_values(next_job), "ConditionExpression": "attribute_not_exists(#e)", "ExpressionAttributeNames": {"#e": "entry"}}},
        {"Update": {"TableName": messages.name, "Key": typed_values({"thread": "DELETEJOBS", "entry": job["entry"]}),
            "UpdateExpression": "SET #processed = :yes REMOVE username", "ExpressionAttributeNames": {"#processed": "processed"}, "ExpressionAttributeValues": typed_values({":yes": True})}},
        {"Update": {"TableName": table.name, "Key": typed_values({"id": member}),
            "UpdateExpression": "SET deletionJob = :next, deletionPhase = :phase, deletionCursor = :cursor",
            "ConditionExpression": "deletionJob = :current AND deleting = :yes",
            "ExpressionAttributeValues": typed_values({":next": next_job["entry"], ":phase": next_phase, ":cursor": cursor or {}, ":current": job["entry"], ":yes": True})}},
    ]
    if not deletion_transaction(actions):
        latest = table.get_item(Key={"id": member}, ConsistentRead=True).get("Item", {})
        if latest.get("deletionJob") == job["entry"]:
            raise RuntimeError("Account deletion checkpoint must be retried.")
