"""Public XP levels and the most-liked poems ranking."""
LEVELS = [
    (0, "Seed"), (100, "Sprout"), (300, "Seedling"), (600, "Sapling"),
    (1000, "Young Poet"), (1500, "Growing Tree"), (2500, "Blossoming Tree"),
    (4000, "Autumn Maple"), (6000, "Evergreen"), (10000, "Mighty Oak"),
    (15000, "Elder Tree"), (25000, "Ancient Oak"), (50000, "Legendary Poet"),
]


def progression(profile):
    xp = max(0, int(profile.get("xp", 0)))
    position = max(i for i, (threshold, _) in enumerate(LEVELS) if xp >= threshold)
    next_xp = LEVELS[position+1][0] if position+1 < len(LEVELS) else None
    return {"xp": xp, "level": position+1, "levelName": LEVELS[position][1],
            "levelStart": LEVELS[position][0], "nextLevelXp": next_xp}


def ranking_key(poem_id, count):
    return {"thread": "RANKING", "entry": "P#" + str(count).zfill(16) + "#" + poem_id}


def ranking_record(poem, count):
    return {**ranking_key(poem["id"], count),
            **{field: poem[field] for field in ("id", "authorId", "authorName", "title", "language", "createdAt")},
            "likeCount": count}


def leaderboard(event, reply):
    options = {"KeyConditionExpression": Key("thread").eq("RANKING"),
               "ConsistentRead": True, "ScanIndexForward": False, "Limit": 20}
    cursor = (event.get("queryStringParameters") or {}).get("cursor")
    if cursor:
        if not re.fullmatch(r"P#\d{16}#[a-f0-9-]{36}", cursor):
            return reply(400, error="Invalid ranking cursor.")
        options["ExclusiveStartKey"] = {"thread": "RANKING", "entry": cursor}
    rows = messages.query(**options)
    visible = visible_poem_ids(rows["Items"])
    result = [{**{k: row[k] for k in ("id","authorId","authorName","title","language","createdAt")},
               "likeCount": int(row["likeCount"])} for row in rows["Items"] if row["id"] in visible]
    return reply(200, poems=result, cursor=(rows.get("LastEvaluatedKey") or {}).get("entry"))
