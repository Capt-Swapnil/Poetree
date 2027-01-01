"""Durable activity inbox and idempotent stream notifications."""
from boto3.dynamodb.types import TypeDeserializer

def notification_request(event, member, reply):
    route = event["requestContext"]["routeKey"]
    key = {"recipient": member}
    if route == "GET /notifications":
        options = {"KeyConditionExpression": Key("recipient").eq(member), "ConsistentRead": True,
                   "ScanIndexForward": False, "Limit": 25}
        cursor = (event.get("queryStringParameters") or {}).get("cursor")
        if cursor:
            if len(cursor) > 250 or not re.fullmatch(r"[A-Za-z0-9:#._-]+", cursor):
                return reply(400, error="Invalid notification cursor.")
            options["ExclusiveStartKey"] = {**key, "entry": cursor}
        profile = table.get_item(Key={"id":member},ConsistentRead=True).get("Item",{})
        hidden = set(profile.get("ignoredUsers",())) | set(profile.get("blockedUsers",()))
        result = notifications.query(**options)
        visible = [row for row in result["Items"] if row["actorId"] not in hidden and not contact_blocked(member,row["actorId"])]
        return reply(200, notifications=[{k:row[k] for k in
            ("entry","kind","actorId","actorName","label","target","createdAt","read")} for row in visible],
            cursor=(result.get("LastEvaluatedKey") or {}).get("entry"))
    try:
        data = json.loads(event.get("body") or "")
        entry = data["entry"]
        if not isinstance(entry,str) or len(entry)>250 or not re.fullmatch(r"[A-Za-z0-9:#._-]+",entry):
            raise ValueError()
    except (ValueError,TypeError,KeyError):
        return reply(400,error="Choose a notification.")
    try:
        notifications.update_item(Key={**key,"entry":entry},UpdateExpression="SET #read = :yes",
            ConditionExpression="attribute_exists(#entry)",ExpressionAttributeNames={"#read":"read","#entry":"entry"},
            ExpressionAttributeValues={":yes":True})
    except ClientError as error:
        if error.response["Error"]["Code"]!="ConditionalCheckFailedException":
            raise
        return reply(404,error="Notification unavailable.")
    return reply(200,saved=True)


def notification_stream(event, _context):
    deserializer = TypeDeserializer()
    def unpack(raw):
        return {k:deserializer.deserialize(v) for k,v in raw.items()}
    names = {}
    def name(member):
        if member not in names:
            names[member] = table.get_item(Key={"id":member},ConsistentRead=True).get("Item",{}).get("name") or "Poetree member"
        return names[member]
    def deliver(recipient,actor,kind,label,target,event_id,stamp):
        if not recipient or recipient==actor:
            return
        try:
            item = {"recipient":recipient,"entry":stamp+"#"+event_id,
                "actorId":actor,"actorName":name(actor),"kind":kind,"label":label,
                "target":target,"createdAt":stamp,"read":False}
            transaction_client.transact_write_items(TransactItems=[active_condition(recipient), active_condition(actor),
                {"Put": {"TableName": notifications.name, "Item": typed_values(item),
                    "ConditionExpression": "attribute_not_exists(#entry)", "ExpressionAttributeNames": {"#entry": "entry"}}}])
        except ClientError as error:
            cancelled = error.response["Error"]["Code"] == "TransactionCanceledException"
            conditional = any(reason.get("Code") == "ConditionalCheckFailed" for reason in error.response.get("CancellationReasons", []))
            if not (cancelled and conditional):
                raise
    def create_job(item):
        try:
            messages.put_item(Item=item,ConditionExpression="attribute_not_exists(#entry)",ExpressionAttributeNames={"#entry":"entry"})
        except ClientError as error:
            if error.response["Error"]["Code"]!="ConditionalCheckFailedException":
                raise
    for record in event.get("Records",[]):
        image=record.get("dynamodb",{})
        new=unpack(image.get("NewImage",{}));old=unpack(image.get("OldImage",{}))
        if not new:
            continue
        event_id=record["eventID"]
        stamp=datetime.fromtimestamp(float(image["ApproximateCreationDateTime"]),timezone.utc).isoformat(timespec="milliseconds").replace("+00:00","Z")
        entry=new.get("entry","")
        if new.get("thread")=="DELETEJOBS":
            if record["eventName"]=="INSERT":
                deletion_step(new)
            continue
        if new.get("thread")=="NOTIFICATIONJOBS":
            options={"KeyConditionExpression":Key("thread").eq("COMP#"+new["competitionId"])&Key("entry").begins_with("E#"),
                     "ConsistentRead":True,"Limit":20}
            if new.get("cursor"):
                options["ExclusiveStartKey"]={"thread":"COMP#"+new["competitionId"],"entry":new["cursor"]}
            page=messages.query(**options)
            for row in page["Items"]:
                deliver(row["authorId"],new["hostId"],"competition","announced results for "+new["title"] if new["phase"]=="awarded"
                    else "cancelled "+new["title"],"competition:"+new["competitionId"],"COMP-"+new["competitionId"]+"-"+new["phase"],new["stamp"])
            if page.get("LastEvaluatedKey"):
                cursor=page["LastEvaluatedKey"]["entry"]
                create_job({**new,"entry":new["competitionId"]+"#"+new["phase"]+"#"+cursor,"cursor":cursor})
            continue
        if new.get("thread","").startswith("COMP#") and entry=="META" and new.get("state") in ("awarded","cancelled") and old.get("state")=="open":
            create_job({"thread":"NOTIFICATIONJOBS","entry":new["id"]+"#"+new["state"]+"#START",
                "competitionId":new["id"],"phase":new["state"],"title":new["name"],
                "hostId":new["hostId"],"stamp":stamp})
        elif new.get("poemId") and (entry.startswith("L#") or entry.startswith("C#")) and record["eventName"]=="INSERT":
            poem=poems.get_item(Key={"id":new["poemId"]},ConsistentRead=True).get("Item")
            if poem and poem.get("kind") != "classic":
                actor=entry[2:] if entry.startswith("L#") else new["authorId"]
                kind="like" if entry.startswith("L#") else "comment"
                label = "post" if poem.get("kind") == "post" else "poem"
                deliver(poem["authorId"],actor,kind,"liked your " + label if kind=="like" else "commented on your " + label,
                        ("readPoem:" if kind=="like" else "readComments:")+poem["id"],event_id,stamp)
        elif new.get("memberId","").startswith("PAIR#"):
            members=[new["memberId"][5:],entry]
            for side in (0,1):
                if new.get("follow"+str(side)) and not old.get("follow"+str(side)):
                    deliver(members[1-side],members[side],"follow","followed you","publicProfile:"+members[side],event_id,stamp)
        elif entry.startswith("M#") and record["eventName"]=="INSERT":
            thread=new["thread"];parts=thread.split(".");recipients=[]
            if parts[0]=="d" and len(parts)==3:
                recipients=parts[1:]
            elif parts[0]=="g":
                group=group_item(parts[1])
                recipients=list(group.get("members",())) if group else []
            for recipient in recipients:
                deliver(recipient,new["authorId"],"message","sent a group message" if parts[0]=="g" else "sent you a message",
                        "liveThread:"+thread,event_id,stamp)
        elif new.get("thread","").startswith("g.") and entry=="META":
            for recipient in set(new.get("invited",()))-set(old.get("invited",())):
                deliver(recipient,new["owner"],"group-invite","invited you to "+new["name"],"liveInbox",event_id,stamp)
    return {"processed":len(event.get("Records",[]))}
