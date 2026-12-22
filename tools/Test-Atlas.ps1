param([switch]$Pending)
$ErrorActionPreference='Stop'
$file = if ($Pending) { 'atlas-app.pending.dpapi' } else { 'atlas-app.dpapi' }
$secret=ConvertTo-SecureString (Get-Content -LiteralPath (Join-Path $HOME ".krikbuzz\$file") -Raw).Trim()
$test=@'
let stage="login", fail=false, created=false, dbTest, coll, name;
function check(ok,label){if(!ok)throw new Error("check failed");print("PASS "+label)}
try {
 const password=process.env.KB_DB_CHECK;
 delete process.env.KB_DB_CHECK;
 const connection=new Mongo("mongodb+srv://krikbuzz_app:"+encodeURIComponent(password)+"@krikbuzzlive.xflavrr.mongodb.net/krikbuzz?authSource=admin&tls=true&retryWrites=true&w=majority&serverSelectionTimeoutMS=15000");
 dbTest=connection.getDB("krikbuzz");
 stage="ping";check(dbTest.runCommand({ping:1}).ok===1,"TLS ping");
 stage="identity";
 const info=dbTest.runCommand({connectionStatus:1}).authInfo;
 check(info.authenticatedUsers.some(u=>u.user==="krikbuzz_app"),"krikbuzz_app authenticated");
 check(info.authenticatedUserRoles.length===1 && info.authenticatedUserRoles[0].role==="readWrite" && info.authenticatedUserRoles[0].db==="krikbuzz","readWrite on krikbuzz only");
 const id=new ObjectId();
 name="setup_check_"+id.toHexString();
 stage="create collection";
 check(dbTest.createCollection(name).ok===1,"temporary collection created");
 created=true;
 coll=dbTest.getCollection(name);
 stage="create";check(coll.insertOne({_id:id,runs:10}).acknowledged,"Create");
 stage="read";check(coll.findOne({_id:id}).runs===10,"Read runs 10");
 stage="update";check(coll.updateOne({_id:id},{$inc:{runs:4}}).modifiedCount===1 && coll.findOne({_id:id}).runs===14,"Update verified runs 14");
 stage="delete";check(coll.deleteOne({_id:id}).deletedCount===1 && coll.findOne({_id:id})===null,"Delete verified absent");
} catch(e){fail=true;print("FAIL "+stage+" "+e.name+" "+e.code+" "+e.codeName+" network="+/dns|timeout|ENOTFOUND|ECONN|querySrv/i.test(e.message)+" auth="+/authentication failed|bad auth/i.test(e.message))}
finally{if(created){try{coll.drop();check(!dbTest.getCollectionNames().includes(name),"temporary collection removed")}catch(e){fail=true;print("FAIL cleanup "+name+" "+e.code)}}}
quit(fail?1:0)
'@
try{
 $env:KB_DB_CHECK=[Net.NetworkCredential]::new('krikbuzz_app',$secret).Password
 $env:MONGOSH_DISABLE_TELEMETRY='1'
 $checks = & mongosh.exe --nodb --norc --quiet --eval $test 2>&1 | Where-Object { "$_" -match '^(PASS|FAIL) ' }
 $status=$LASTEXITCODE
 $checks
 if (@($checks -match '^PASS ').Count -ne 9) { $status=1 }
}finally{$env:KB_DB_CHECK=$null;$secret.Dispose()}
if ($status -ne 0) { throw 'MongoDB verification failed. Check the stage reported above.' }
