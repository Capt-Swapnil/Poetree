"""Private account preferences, session invalidation and deletion requests."""
import time

CONTACT_POLICIES = ("everyone", "following", "nobody")


def privacy_settings(profile):
    return {"dmPolicy": profile.get("dmPolicy", "everyone"), "privateImages": profile.get("privateImages", True),
            "groupInvites": profile.get("groupInvites", "everyone"), "privacyVersion": int(profile.get("privacyVersion", 0))}


def recent_auth(claims):
    try:
        age = int(time.time()) - int(claims.get("auth_time", 0))
        return -30 <= age <= 300
    except (ValueError, TypeError):
        return False


def account_unavailable(profile):
    return bool(profile.get("deleting") or profile.get("deleted") or int(profile.get("restrictionUntil", 0)) > int(time.time()))


def contact_permission(sender, recipient, field):
    if account_unavailable(recipient) or not recipient.get("verifiedAt"):
        return False
    policy = privacy_settings(recipient)[field]
    return policy == "everyone" or (policy == "following" and sender in recipient.get("followingUsers", ()))


def active_condition(member, require_policy=False):
    result = {"ConditionCheck": {"TableName": table.name, "Key": typed_values({"id": member}),
            "ConditionExpression": "attribute_exists(verifiedAt) AND (attribute_not_exists(restrictionUntil) OR restrictionUntil <= :now)",
            "ExpressionAttributeValues": typed_values({":now": int(time.time())})}}
    if require_policy:
        policy_guard(result["ConditionCheck"])
    return result


def typed_values(values):
    serializer = TypeSerializer()
    return {key: serializer.serialize(value) for key, value in values.items()}


def recipient_condition(member, profile, sender=None, policy=None, require_policy=False):
    version = int(profile.get("privacyVersion", 0))
    condition = "attribute_exists(verifiedAt) AND (attribute_not_exists(restrictionUntil) OR restrictionUntil <= :now) AND " + ("privacyVersion = :version" if version else "attribute_not_exists(privacyVersion)")
    values = {":now": int(time.time()), **({":version": version} if version else {})}
    if policy and privacy_settings(profile)[policy] == "following":
        condition += " AND contains(followingUsers, :sender)"
        values[":sender"] = sender
    operation = {"TableName": table.name, "Key": typed_values({"id": member}), "ConditionExpression": condition}
    if values:
        operation["ExpressionAttributeValues"] = typed_values(values)
    if require_policy:
        policy_guard(operation)
    return {"ConditionCheck": operation}


def settings_request(event, claims, profile, reply):
    member = claims["sub"]
    route = event["requestContext"]["routeKey"]
    if route == "GET /account/deletion":
        return reply(200, status="complete" if profile.get("deleted") else "processing" if profile.get("deleting") else "not-requested")
    if route == "GET /account/settings":
        return reply(200, **privacy_settings(profile), email=claims.get("email", ""), recentAuthentication=recent_auth(claims), freshUntil=int(claims.get("auth_time", 0)) + 300)
    try:
        raw = event.get("body") or "{}"
        if len(raw) > 2000:
            raise ValueError()
        payload = json.loads(raw)
        if not isinstance(payload, dict):
            raise ValueError()
    except (ValueError, TypeError):
        return reply(400, error="Invalid account settings request.")
    if route == "PUT /account/settings":
        dm, images, invites = payload.get("dmPolicy"), payload.get("privateImages"), payload.get("groupInvites")
        if dm not in CONTACT_POLICIES or invites not in CONTACT_POLICIES or type(images) is not bool:
            return reply(400, error="Choose valid messaging and image preferences.")
        if not profile.get("verifiedAt"):
            return reply(409, error="Verify your country first.")
        table.update_item(Key={"id": member},
            UpdateExpression="SET dmPolicy = :dm, privateImages = :images, groupInvites = :invites ADD privacyVersion :one",
            ConditionExpression="attribute_exists(verifiedAt)",
            ExpressionAttributeValues={":dm": dm, ":images": images, ":invites": invites, ":one": 1})
        return reply(200, **privacy_settings(table.get_item(Key={"id": member}, ConsistentRead=True)["Item"]))
    if not recent_auth(claims):
        return reply(409, error="Sign in again to confirm this sensitive account change.")
    username = claims.get("cognito:username") or member
    if route == "POST /account/security/revoke":
        cognito.admin_user_global_sign_out(UserPoolId=os.environ["USER_POOL_ID"], Username=username)
        table.update_item(Key={"id": member}, UpdateExpression="SET sessionValidAfter = :now",
                          ConditionExpression="attribute_not_exists(deleting) AND attribute_not_exists(deleted)",
                          ExpressionAttributeValues={":now": int(time.time())})
        return reply(200, signedOut=True)
    if route == "POST /account/delete":
        if payload.get("confirmation") != "DELETE":
            return reply(400, error="Type DELETE to request permanent account deletion.")
        job = deletion_job(member, username, "evidence")
        now = datetime.now(timezone.utc).isoformat()
        try:
            transaction_client.transact_write_items(TransactItems=[
                {"Update": {"TableName": table.name, "Key": typed_values({"id": member}),
                    "UpdateExpression": "SET deleting = :yes, deletionJob = :job, deletionPhase = :phase, deletionStartedAt = :now, #name = :name, bio = :empty, photo = :empty, moderator = :no, premiumUntil = :zero, sessionValidAfter = :epoch REMOVE verifiedAt, country, ignoredUsers, blockedUsers, followingUsers, dmPolicy, groupInvites, privateImages",
                    "ConditionExpression": "attribute_not_exists(deleting) AND attribute_not_exists(deleted)",
                    "ExpressionAttributeNames": {"#name": "name"},
                    "ExpressionAttributeValues": typed_values({":yes": True, ":no": False, ":zero": 0, ":job": job["entry"], ":phase": "evidence", ":now": now, ":name": "Deleted poet", ":empty": "", ":epoch": int(time.time())})}},
                {"Put": {"TableName": messages.name, "Item": typed_values(job), "ConditionExpression": "attribute_not_exists(#e)", "ExpressionAttributeNames": {"#e": "entry"}}},
                {"Delete": {"TableName": messages.name, "Key": typed_values({"thread": "SEARCH#POETS", "entry": member})}},
            ])
        except ClientError as error:
            if error.response["Error"]["Code"] != "TransactionCanceledException":
                raise
            existing = table.get_item(Key={"id": member}, ConsistentRead=True).get("Item", {})
            if not (existing.get("deleting") or existing.get("deleted")):
                return reply(409, error="The account changed. Refresh and try again.")
        return reply(202, deletionRequested=True)
    return reply(404, error="Settings route unavailable.")
