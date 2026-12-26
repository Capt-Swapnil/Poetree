// Seed the ranking for poems liked before the ranking feature was deployed.
import {spawnSync} from "node:child_process";
import {mkdtempSync,writeFileSync,rmSync,rmdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const region=process.env.AWS_REGION||"us-east-1",stack=process.env.POETREE_STACK||"poetree-accounts";
const temp=mkdtempSync(join(tmpdir(),"poetree-ranking-"));
function aws(service,action,body){
  const file=join(temp,"input.json");writeFileSync(file,JSON.stringify(body));
  const result=spawnSync("aws",[service,action,"--region",region,"--no-cli-pager","--output","json","--cli-input-json","file://"+file],{encoding:"utf8"});
  if(result.status)throw new Error(result.stderr);
  return JSON.parse(result.stdout||"null");
}
try{
  const table=name=>aws("cloudformation","describe-stack-resource",{StackName:stack,LogicalResourceId:name}).StackResourceDetail.PhysicalResourceId;
  const poems=table("Poems"),messages=table("Messages");let cursor,count=0;
  do{
    const page=aws("dynamodb","scan",{TableName:poems,Limit:50,...(cursor?{ExclusiveStartKey:cursor}:{})});
    for(const row of page.Items){
      const likes=Number(row.likeCount?.N||0);if(likes<1)continue;
      const item={thread:{S:"RANKING"},entry:{S:"P#"+String(likes).padStart(16,"0")+"#"+row.id.S}};
      for(const key of ["id","authorId","authorName","title","language","createdAt","likeCount"])item[key]=row[key];
      try{
        aws("dynamodb","transact-write-items",{TransactItems:[
          {ConditionCheck:{TableName:poems,Key:{id:row.id},ConditionExpression:"likeCount = :count",ExpressionAttributeValues:{":count":row.likeCount}}},
          {Put:{TableName:messages,Item:item}}
        ]});count++;
      }catch(error){if(!error.message.includes("TransactionCanceledException"))throw error}
    }
    cursor=page.LastEvaluatedKey;
  }while(cursor);
  console.log("Seeded "+count+" ranked poems.");
}finally{rmSync(join(temp,"input.json"),{force:true});rmdirSync(temp)}
