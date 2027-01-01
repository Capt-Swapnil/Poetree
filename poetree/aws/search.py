"""Bounded, paginated search over public-only directory records in DynamoDB."""
import unicodedata

POEM_THEMES = {"love": "Love", "pain": "Pain", "grief": "Grief", "nature": "Nature", "hope": "Hope",
               "life": "Life", "friendship": "Friendship", "family": "Family", "spirituality": "Spirituality",
               "identity": "Identity", "social-justice": "Social justice", "dreams": "Dreams", "memories": "Memories",
               "death": "Death", "humor": "Humor", "lgbtq": "LGBTQ+", "christian": "Christian", "christmas": "Christmas",
               "haiku": "Haiku", "rhyme": "Rhyme", "sad": "Sad", "society": "Society", "adulthood": "Adulthood", "teen-life": "Teen life", "other": "Other"}
LANGUAGE_ALIASES = {
    "english": ("en",), "hindi": ("hi", "हिंदी", "हिन्दी"), "bengali": ("bn", "বাংলা"),
    "urdu": ("ur", "اردو"), "spanish": ("es", "español"), "french": ("fr", "français"),
    "arabic": ("ar", "العربية"), "portuguese": ("pt", "português"), "chinese": ("zh", "中文"),
    "japanese": ("ja", "日本語"), "russian": ("ru", "русский"), "tamil": ("ta", "தமிழ்"),
    "telugu": ("te", "తెలుగు"), "marathi": ("mr", "मराठी"), "punjabi": ("pa", "ਪੰਜਾਬੀ"),
    "german": ("de", "deutsch"), "italian": ("it", "italiano"), "korean": ("ko", "한국어"), "turkish": ("tr", "türkçe"),
}


def search_normalize(value):
    return " ".join(unicodedata.normalize("NFKC", value).casefold().split())


def language_key(value):
    normalized = search_normalize(value)
    return next((key for key, aliases in LANGUAGE_ALIASES.items() if normalized == key or normalized in aliases), normalized)


def valid_themes(value):
    if not isinstance(value, list) or len(value) > 3 or any(not isinstance(theme, str) or theme not in POEM_THEMES for theme in value):
        raise ValueError("Choose up to three poem themes.")
    return sorted(set(value))


def search_document(kind, item):
    if kind == "poems":
        if item.get("hidden") or item.get("kind") == "post":
            return None
        return {"thread": "SEARCH#POEMS", "entry": item["chronology"], "id": item["id"],
                "searchText": search_normalize(" ".join(item.get(key, "") for key in ("title", "body", "authorName"))),
                "languageKey": language_key(item["language"]), "themes": item.get("themes", [])}
    if not item.get("verifiedAt"):
        return None
    return {"thread": "SEARCH#POETS", "entry": item["id"], "id": item["id"],
            "searchText": search_normalize((item.get("name") or "Poetree member") + " " + item.get("bio", "") + " " + item.get("username", ""))}


def search_request(event, reply):
    query = event.get("queryStringParameters") or {}
    kind, text = query.get("kind", "poems"), query.get("q", "")
    language, theme = query.get("language", ""), query.get("theme", "")
    if kind not in ("poems", "poets") or len(text) > 100 or len(language) > 40 or (theme and theme not in POEM_THEMES):
        return reply(400, error="Check your search text, language and theme.")
    if kind == "poets" and (language or theme):
        return reply(400, error="Language and theme filters apply to poems. Search poets by name or bio.")
    text, language = search_normalize(text), language_key(language)
    terms = text.split()
    if len(terms) > 6:
        return reply(400, error="Use up to six search words.")
    partition = "SEARCH#" + kind.upper()
    context = {"kind": kind, "q": text, "language": language, "theme": theme}
    key = None
    cursor = query.get("cursor")
    if cursor:
        try:
            if len(cursor) > 4096:
                raise ValueError()
            decoded = json.loads(base64.b64decode(cursor, altchars=b"-_", validate=True))
            if not isinstance(decoded, dict) or set(decoded) != {"context", "key"} or decoded["context"] != context:
                raise ValueError()
            key = decoded["key"]
            if not isinstance(key, dict) or set(key) != {"thread", "entry"} or key["thread"] != partition or not isinstance(key["entry"], str):
                raise ValueError()
            if kind == "poets":
                if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", key["entry"]):
                    raise ValueError()
            elif not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z#[a-f0-9-]{36}", key["entry"]):
                raise ValueError()
        except (ValueError, TypeError, KeyError, binascii.Error):
            return reply(400, error="This search cursor is invalid or belongs to different filters. Start a new search.")
    results = []
    for _ in range(5):
        options = {"KeyConditionExpression": Key("thread").eq(partition), "ScanIndexForward": False,
                   "ConsistentRead": True, "Limit": 20 - len(results)}
        condition = None
        for word in terms:
            term = Attr("searchText").contains(word)
            condition = condition & term if condition is not None else term
        for field, value in (("languageKey", language), ("themes", theme)):
            if value:
                term = Attr(field).contains(value) if field == "themes" else Attr(field).eq(value)
                condition = condition & term if condition is not None else term
        if condition is not None:
            options["FilterExpression"] = condition
        if key:
            options["ExclusiveStartKey"] = key
        page = messages.query(**options)
        rows = page["Items"]
        store = poems if kind == "poems" else table
        if rows:
            fields = ("id", "chronology", "authorId", "authorName", "title", "body", "language", "themes", "createdAt", "excerpt", "hidden", "likeCount", "commentCount") if kind == "poems" else (
                "id", "name", "bio", "username", "country", "verifiedAt", "followerCount", "followingCount", "xp")
            batch = database.batch_get_item(RequestItems={store.name: {"Keys": [{"id": row["id"]} for row in rows], "ConsistentRead": True,
                "ProjectionExpression": ", ".join("#f" + str(i) for i in range(len(fields))),
                "ExpressionAttributeNames": {"#f" + str(i): field for i, field in enumerate(fields)}}})
            if batch.get("UnprocessedKeys"):
                return reply(503, error="Search is busy. Retry this search in a moment.")
            items = {item["id"]: item for item in batch["Responses"][store.name]}
            # Verify canonical records, including moderation visibility, before returning any indexed match.
            for row in rows:
                item = items.get(row["id"])
                document = search_document(kind, item) if item else None
                if not document or not all(word in document["searchText"] for word in terms):
                    continue
                if kind == "poems":
                    if (language and document["languageKey"] != language) or (theme and theme not in document["themes"]):
                        continue
                    results.append(poem_fields(item, full=True))
                else:
                    results.append({"id": item["id"], "name": item.get("name") or "Poetree member", "country": item.get("country"),
                                    "bio": item.get("bio", ""), "followerCount": int(item.get("followerCount", 0)),
                                    "followingCount": int(item.get("followingCount", 0)), **progression(item)})
        key = page.get("LastEvaluatedKey")
        if not key or len(results) >= 20:
            break
    token = base64.urlsafe_b64encode(json.dumps({"context": context, "key": key}).encode()).decode() if key else None
    return reply(200, **{kind: results}, kind=kind, cursor=token)
