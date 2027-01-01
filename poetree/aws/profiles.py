"""Public poet pages with owner-bound pagination and canonical poem visibility."""
PROFILE_PAGE_SIZE = 12


def profile_cursor(token, owner):
    if not isinstance(token, str) or len(token) > 600:
        raise ValueError()
    value = json.loads(base64.b64decode(token, altchars=b"-_", validate=True))
    if not isinstance(value, dict) or set(value) != {"id", "authorId", "chronology"}:
        raise ValueError()
    if value["authorId"] != owner or not all(isinstance(part, str) for part in value.values()):
        raise ValueError()
    when, separator, poem_id = value["chronology"].partition("#")
    if not separator or poem_id != value["id"] or not POEM_ID.fullmatch(poem_id) or not DATE.fullmatch(when):
        raise ValueError()
    return value


def public_profile_request(event, reply):
    profile_id = (event.get("pathParameters") or {}).get("id", "")
    if not isinstance(profile_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", profile_id):
        return reply(404, error="Profile unavailable.")
    public = table.get_item(Key={"id": profile_id}, ConsistentRead=True).get("Item", {})
    if not public.get("verifiedAt") or public.get("deleting") or public.get("deleted"):
        return reply(404, error="Profile unavailable.")
    options = {"IndexName": "ByAuthor", "KeyConditionExpression": Key("authorId").eq(profile_id),
               "ScanIndexForward": False, "Limit": PROFILE_PAGE_SIZE}
    cursor = (event.get("queryStringParameters") or {}).get("cursor")
    if cursor is not None:
        try:
            options["ExclusiveStartKey"] = profile_cursor(cursor, profile_id)
        except (ValueError, TypeError, binascii.Error):
            return reply(400, error="Invalid profile poem cursor.")
    try:
        page = poems.query(**options)
    except ClientError as error:
        details = error.response["Error"]
        if details["Code"] != "ValidationException" or "backfilling global secondary index" not in details["Message"]:
            raise
        page = None
    publications = None if page is None else []
    if page and page["Items"]:
        fields = ("id", "authorId", "title", "language", "createdAt", "body", "likeCount", "commentCount", "hidden", "themes", "kind")
        snapshot = database.batch_get_item(RequestItems={poems.name: {
            "Keys": [{"id": row["id"]} for row in page["Items"]], "ConsistentRead": True,
            "ProjectionExpression": ", ".join("#f" + str(i) for i in range(len(fields))),
            "ExpressionAttributeNames": {"#f" + str(i): field for i, field in enumerate(fields)},
        }})
        if snapshot.get("UnprocessedKeys"):
            return reply(503, error="Publications are busy. Please try again.")
        canonical = {row["id"]: row for row in snapshot["Responses"][poems.name]}
        for row in page["Items"]:
            poem = canonical.get(row["id"])
            if not poem or poem.get("hidden") or poem.get("authorId") != profile_id:
                continue
            publications.append({**{key: poem[key] for key in ("id", "title", "language", "createdAt", "body")},
                                 **engagement_counts(poem), "themes": poem.get("themes", []), "kind": poem.get("kind", "poem")})
    next_key = page.get("LastEvaluatedKey") if page else None
    return reply(200, id=profile_id, name=public.get("name") or "Poetree member", country=public["country"],
                 username=public.get("username"), bio=public.get("bio", ""), photo=public.get("photo", ""),
                 poems=[row for row in publications if row["kind"] != "post"] if publications is not None else None,
                 posts=[row for row in publications if row["kind"] == "post"] if publications is not None else None,
                 cursor=base64.urlsafe_b64encode(json.dumps(next_key).encode()).decode() if next_key else None,
                 **profile_style(public), **progression(public),
                 followerCount=int(public.get("followerCount", 0)), followingCount=int(public.get("followingCount", 0)))
