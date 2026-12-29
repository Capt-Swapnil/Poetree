"""Account API behind API Gateway's Cognito JWT authorizer."""
import base64
import binascii
import hmac
import json
import os
import re
from datetime import datetime, timezone

import boto3
from boto3.dynamodb.conditions import Attr
from botocore.exceptions import ClientError

database = boto3.resource("dynamodb")
table = database.Table(os.environ["ACCOUNT_TABLE"])
poems = database.Table(os.environ["POEM_TABLE"])
engagement = database.Table(os.environ["ENGAGEMENT_TABLE"])
ledger = database.Table(os.environ["LEAVES_LEDGER"])
transaction_client = boto3.client("dynamodb")
notifications = database.Table(os.environ["NOTIFICATIONS_TABLE"])
messages = database.Table(os.environ["CHAT_TABLE"])
image_store = boto3.client("s3")
cognito = boto3.client("cognito-idp")


def response(status_code, **payload):
    return {
        "statusCode": status_code,
        "headers": {"cache-control": "no-store", "content-type": "application/json",
                    "x-content-type-options": "nosniff"},
        "body": json.dumps(payload),
    }


def country_code(text):
    return text if isinstance(text, str) and re.fullmatch(r"[A-Z]{2}", text) and text not in ("XX", "ZZ") else None


def valid_photo(value):
    if value == "":
        return True
    try:
        sanitize_image(value, avatar=True)
    except ValueError:
        return False
    return True


def handler(event, _context):
    if "Records" in event and "requestContext" not in event:
        return notification_stream(event, _context)
    headers = event.get("headers") or {}
    if not hmac.compare_digest(headers.get("x-poetree-origin", ""), os.environ["ORIGIN_KEY"]):
        return response(403, error="Use the Poetree account endpoint.")
    context = event["requestContext"]
    route = context["routeKey"]
    if route == "GET /search":
        return search_request(event, response)
    if route == "GET /leaderboard":
        return leaderboard(event, response)
    if route in ("GET /poems", "GET /poems/{id}"):
        return poem_request(event, table, poems, response)
    if route == "GET /poems/{id}/comments":
        return engage_request(event, table, poems, engagement, response)
    if route.startswith("GET /competitions"):
        return competition_request(event, None, response)
    if route == "GET /profiles/{id}":
        profile_id = (event.get("pathParameters") or {}).get("id", "")
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", profile_id):
            return response(404, error="Profile unavailable.")
        public = table.get_item(Key={"id": profile_id}, ConsistentRead=True).get("Item", {})
        if not public.get("verifiedAt"):
            return response(404, error="Profile unavailable.")
        try:
            publications = poems.query(
                IndexName="ByAuthor", KeyConditionExpression=Key("authorId").eq(profile_id),
                ScanIndexForward=False, Limit=6,
            )["Items"]
        except ClientError as error:
            details = error.response["Error"]
            if details["Code"] != "ValidationException" or "backfilling global secondary index" not in details["Message"]:
                raise
            recent = poems.query(
                IndexName="Latest", KeyConditionExpression=Key("feed").eq("public"),
                FilterExpression=Attr("authorId").eq(profile_id), ScanIndexForward=False, Limit=24,
            )
            publications = recent["Items"][:6]
            if not publications and recent.get("LastEvaluatedKey"):
                publications = None
        if publications is not None:
            visible = visible_poem_ids(publications)
            publications = [row for row in publications if row["id"] in visible]
        return response(
            200, name=public.get("name") or "Poetree member",
            country=public["country"], bio=public.get("bio", ""), photo=public.get("photo", ""),
            poems=[{key: poem[key] for key in ("id", "title", "language")} for poem in publications]
                  if publications is not None else None,
            **profile_style(public),
            **progression(public),
            followerCount=int(public.get("followerCount", 0)),
            followingCount=int(public.get("followingCount", 0)),
        )
    claims = context.get("authorizer", {}).get("jwt", {}).get("claims", {})
    if claims.get("token_use") != "id" or str(claims.get("email_verified")).lower() != "true" or not claims.get("sub"):
        return response(403, error="Sign in with a confirmed email.")
    session_profile = table.get_item(Key={"id": claims["sub"]}, ConsistentRead=True).get("Item", {})
    if route == "GET /account/deletion":
        return settings_request(event, claims, session_profile, response)
    if session_profile.get("deleting") or session_profile.get("deleted"):
        return response(401, error="This account is unavailable.")
    restricted = restriction(session_profile)["state"] != "active"
    personal_routes = ("GET /account/policies", "POST /account/policies", "GET /account", "GET /account/settings", "PUT /account/settings", "POST /account/delete", "POST /account/security/revoke")
    if restricted and route not in personal_routes:
        return response(403, error="This account is " + restriction(session_profile)["state"] + ". Review account settings for details or deletion.")
    if not restricted and session_profile.get("sessionValidAfter") is not None and (int(claims.get("iat", 0)) <= int(session_profile["sessionValidAfter"]) or int(claims.get("auth_time", 0)) <= int(session_profile["sessionValidAfter"])):
        return response(401, error="Sign in again. Your previous sessions have ended.")
    if policy_required_route(event) and not policy_current(session_profile):
        return response(428, code="POLICY_ACCEPTANCE_REQUIRED", error="Review and accept the preview policies before publishing or chatting.")
    if not abuse_guard(event, claims["sub"]):
        result = response(429, error="Too many requests or repeated comments. Please wait before trying again.")
        result["headers"]["retry-after"] = "60"
        return result
    if route in ("GET /account/policies", "POST /account/policies"):
        return policy_request(event, claims["sub"], session_profile, response)
    if route in ("GET /admin/accounts/{id}", "POST /admin/accounts/{id}"):
        return account_moderation(event, claims, session_profile, response)
    if route in ("GET /account/settings", "PUT /account/settings", "POST /account/security/revoke", "POST /account/delete"):
        return settings_request(event, claims, session_profile, response)
    if route in ("POST /poems", "DELETE /poems/{id}", "PUT /poems/{id}/themes"):
        return poem_request(event, table, poems, response, claims)
    if route in ("GET /poems/{id}/like", "PUT /poems/{id}/like", "POST /poems/{id}/comments"):
        return engage_request(event, table, poems, engagement, response, claims)
    if route in ("GET /account/wallet", "POST /account/wallet/gifts",
                 "POST /account/wallet/unlocks", "PUT /account/wallet/style"):
        return wallet_request(event, claims["sub"], table, ledger, response)
    if route in ("GET /relationships/{id}", "PUT /relationships/{id}"):
        return social_request(event, claims["sub"], response)
    if route == "POST /reports" or route.startswith(("GET /admin/reports", "POST /admin/reports")):
        return moderation_request(event, claims["sub"], response)
    if route in ("GET /account/membership", "POST /rooms", "GET /rooms/{id}", "PUT /rooms/{id}"):
        return premium_request(event, claims["sub"], response)
    if route.startswith(("GET /chat", "POST /chat")):
        return chat_request(event, claims["sub"], response)
    if route in ("POST /groups", "GET /groups/{id}", "PUT /groups/{id}"):
        return group_request(event, claims["sub"], response)
    if route in ("GET /notifications", "POST /notifications/read"):
        return notification_request(event, claims["sub"], response)
    if route.startswith("POST /competitions"):
        return competition_request(event, claims["sub"], response)
    key = {"id": claims["sub"]}
    detected = country_code(headers.get("cloudfront-viewer-country"))

    def account():
        profile = table.get_item(Key=key, ConsistentRead=True).get("Item", {})
        return response(
            200,
            id=claims["sub"],
            name=profile.get("name", claims.get("nickname", "Poetree member")),
            country=profile.get("country"),
            countryVerifiedAt=profile.get("verifiedAt"),
            suggestedCountry=detected,
            setup=profile.get("setup", False),
            policyAcceptance=policy_status(profile),
            restriction=restriction(profile),
            isModerator=profile.get("moderator") is True,
            bio=profile.get("bio", ""),
            photo=profile.get("photo", ""),
            leaves=int(profile.get("leaves", 0)),
            **progression(profile),
            ignoredUsers=sorted(profile.get("ignoredUsers", ())),
            blockedUsers=sorted(profile.get("blockedUsers", ())),
            followingUsers=sorted(profile.get("followingUsers", ())),
        )

    if route == "GET /account":
        return account()
    try:
        raw = event.get("body") or "{}"
        if len(raw) > 152000:
            return response(413, error="Choose a smaller photo.")
        payload = json.loads(raw)
        if not isinstance(payload, dict):
            raise ValueError()
    except (ValueError, TypeError):
        return response(400, error="Invalid request.")

    if route == "POST /account/country":
        country = country_code(payload.get("country"))
        if not country or country != detected:
            return response(422, error=(
                "We couldn't detect your connection’s country. Try again on another network."
                if not detected else "This country differs from your connection’s location. Check your selection and try again."
            ))
        try:
            table.update_item(Key=key,
                              UpdateExpression="SET country = :country, verifiedAt = :now",
                              ConditionExpression="attribute_not_exists(country) AND attribute_not_exists(deleting) AND attribute_not_exists(deleted)",
                              ExpressionAttributeValues={":country": country, ":now": datetime.now(timezone.utc).isoformat()})
        except ClientError as error:
            if error.response["Error"]["Code"] != "ConditionalCheckFailedException":
                raise
        public_profile = table.get_item(Key=key, ConsistentRead=True).get("Item", {})
        if account_unavailable(public_profile):
            return response(401, error="This account is unavailable.")
        messages.put_item(Item=search_document("poets", public_profile))
        return account()

    if route == "PUT /account/profile":
        name = payload.get("name", "Poetree member")
        bio = payload.get("bio", "")
        photo = payload.get("photo", "")
        if (not isinstance(name, str) or not 1 <= len(name.strip()) <= 48
                or not isinstance(bio, str) or len(bio) > 240 or not valid_photo(photo)):
            return response(400, error="Check the pen name, bio length, and photo size.")
        if photo:
            photo = "data:image/jpeg;base64," + base64.b64encode(sanitize_image(photo, avatar=True)).decode()
        try:
            current = table.get_item(Key=key, ConsistentRead=True).get("Item", {})
            document = search_document("poets", {**current, "id": claims["sub"], "name": name.strip(), "bio": bio.strip()})
            if not document:
                return response(409, error="Verify your country first.")
            serializer = TypeSerializer()
            typed = lambda values: {k: serializer.serialize(v) for k, v in values.items()}
            transaction_client.transact_write_items(TransactItems=[
                {"Update": {"TableName": table.name, "Key": typed(key), "UpdateExpression": "SET #name = :name, bio = :bio, photo = :photo, setup = :done",
                    "ExpressionAttributeNames": {"#name": "name"}, "ExpressionAttributeValues": typed({":name": name.strip(), ":bio": bio.strip(), ":photo": photo, ":done": True}),
                    "ConditionExpression": "attribute_exists(verifiedAt)"}},
                {"Put": {"TableName": messages.name, "Item": typed(document)}},
            ])
        except ClientError as error:
            if error.response["Error"]["Code"] in ("ConditionalCheckFailedException", "TransactionCanceledException"):
                return response(409, error="Verify your country first.")
            raise
        return account()

    return response(404, error="Account route unavailable.")
