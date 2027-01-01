"""Versioned preview policy acknowledgements. No marketing or guardian consent."""
import json

# Filled from the checked, immutable static snapshot by deploy.mjs.
POLICY_CATALOG = json.loads('__POLICY_CATALOG_JSON__')


def policy_current(profile):
    return (profile.get("policyBundleVersion") == POLICY_CATALOG["bundleVersion"]
            and profile.get("policyContentHash") == POLICY_CATALOG["contentHash"]
            and profile.get("policyLanguage") == POLICY_CATALOG["language"]
            and profile.get("policyTermsAgreed") is True
            and profile.get("policyPrivacyAcknowledged") is True
            and bool(profile.get("policyAcceptedAt")))


def policy_status(profile):
    return {"required": not policy_current(profile), "bundleVersion": POLICY_CATALOG["bundleVersion"],
            "contentHash": POLICY_CATALOG["contentHash"], "language": POLICY_CATALOG["language"],
            "acceptedAt": profile.get("policyAcceptedAt") if policy_current(profile) else None}


def policy_required_route(event):
    route = event["requestContext"]["routeKey"]
    if route.startswith(("GET /chat", "POST /chat", "PUT /chat")):
        return True
    if route in ("PUT /account/username", "POST /poems", "POST /poems/{id}/comments", "PUT /poems/{id}/themes", "POST /rooms", "POST /groups", "GET /groups/{id}"):
        return True
    if route == "PUT /groups/{id}":
        try:
            return json.loads(event.get("body") or "{}").get("action") not in ("leave", "decline")
        except (ValueError, TypeError, AttributeError):
            return True
    return False


def policy_guard(operation):
    """Add the actor's policy predicate to a DynamoDB Update or ConditionCheck."""
    operation["ConditionExpression"] = "(" + operation.get("ConditionExpression", "attribute_exists(verifiedAt)") + ") AND policyBundleVersion = :policyBundle AND policyContentHash = :policyHash AND policyTermsAgreed = :policyYes AND policyPrivacyAcknowledged = :policyYes AND policyLanguage = :policyLanguage AND attribute_exists(policyAcceptedAt) AND attribute_not_exists(deleting) AND attribute_not_exists(deleted)"
    operation.setdefault("ExpressionAttributeValues", {}).update(typed_values({
        ":policyBundle": POLICY_CATALOG["bundleVersion"], ":policyHash": POLICY_CATALOG["contentHash"],
        ":policyYes": True, ":policyLanguage": POLICY_CATALOG["language"]}))
    return operation


def policy_request(event, member, profile, reply):
    route = event["requestContext"]["routeKey"]
    thread = "POLICYACCEPT#" + member
    if route == "GET /account/policies":
        history = messages.query(KeyConditionExpression=Key("thread").eq(thread), ConsistentRead=True,
                                 Limit=25, ScanIndexForward=False).get("Items", [])
        return reply(200, catalog=POLICY_CATALOG, acceptance=policy_status(profile),
                     history=[{k: v for k, v in row.items() if k not in ("thread", "entry")} for row in history])
    try:
        raw = event.get("body") or "{}"
        if len(raw) > 2000:
            raise ValueError()
        payload = json.loads(raw)
        if not isinstance(payload, dict):
            raise ValueError()
    except (ValueError, TypeError):
        return reply(400, error="Invalid policy acknowledgement.")
    if payload.get("agreeToTerms") is not True or payload.get("acknowledgePrivacy") is not True:
        return reply(400, error="Read the policies and select both acknowledgements to continue.")
    if any(payload.get(field) != POLICY_CATALOG[field] for field in ("bundleVersion", "contentHash", "language")):
        return reply(409, code="POLICY_VERSION_CHANGED", error="The policies changed. Review the latest version before accepting.")
    if not profile.get("verifiedAt"):
        return reply(409, error="Verify your country first.")
    receipt_key = {"thread": thread, "entry": POLICY_CATALOG["bundleVersion"] + "#" + POLICY_CATALOG["contentHash"]}
    for attempt in range(3):
        previous = messages.get_item(Key=receipt_key, ConsistentRead=True).get("Item")
        stamp = previous["acceptedAt"] if previous else datetime.now(timezone.utc).isoformat()
        receipt = {**receipt_key, **POLICY_CATALOG, "acceptedAt": stamp, "agreeToTerms": True, "acknowledgePrivacy": True}
        actions = [{"Update": {"TableName": table.name, "Key": typed_values({"id": member}),
            "UpdateExpression": "SET policyBundleVersion = :bundle, policyContentHash = :hash, policyAcceptedAt = :stamp, policyLanguage = :lang, policyTermsAgreed = :yes, policyPrivacyAcknowledged = :yes",
            "ConditionExpression": "attribute_exists(verifiedAt) AND attribute_not_exists(deleting) AND attribute_not_exists(deleted)",
            "ExpressionAttributeValues": typed_values({":bundle": POLICY_CATALOG["bundleVersion"], ":hash": POLICY_CATALOG["contentHash"], ":stamp": stamp, ":lang": POLICY_CATALOG["language"], ":yes": True})}}]
        if not previous:
            actions.append({"Put": {"TableName": messages.name, "Item": typed_values(receipt),
                "ConditionExpression": "attribute_not_exists(#entry)", "ExpressionAttributeNames": {"#entry": "entry"}}})
        try:
            transaction_client.transact_write_items(TransactItems=actions)
            return reply(200, acceptance={**policy_status({"policyBundleVersion": POLICY_CATALOG["bundleVersion"], "policyContentHash": POLICY_CATALOG["contentHash"], "policyLanguage": POLICY_CATALOG["language"], "policyTermsAgreed": True, "policyPrivacyAcknowledged": True, "policyAcceptedAt": stamp})})
        except ClientError as error:
            if error.response["Error"]["Code"] != "TransactionCanceledException":
                raise
    return reply(409, error="Your account changed. Reload before accepting again.")
