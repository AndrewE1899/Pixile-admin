import {updateExpense,financeReport,budgetValue} from './finance.js'
import {changeWindow,applies,isWindow} from './maintenance.js'
import {validMonitorURL,runDueChecks,monitoringReport,publicMonitoring,accountsMonitor} from './monitor.js'
import {issuer,pixileIdentityKey, configured, loginPath, callbackPath, beginLogin, finishLogin, completeRedirect} from './oidc.js'
export const groups=['accounts','roles','services','applications','security','audit','flags','analytics','communications','support','status']
export const roles={Owner:groups,'Super Admin':groups.filter(g=>g!=='roles'),'Service Admin':['services','status'],Developer:['applications','flags'],'Security Admin':['security','audit'],Moderator:['support'],'Support Agent':['support'],User:[]}
export const schema=[
'CREATE TABLE IF NOT EXISTS records(kind TEXT NOT NULL,id TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(kind,id))',
'CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,subject TEXT,expires INTEGER,verified INTEGER,csrf TEXT)',
'CREATE TABLE IF NOT EXISTS audit(seq INTEGER PRIMARY KEY AUTOINCREMENT,stamp INTEGER,actor TEXT,reason TEXT,kind TEXT,target TEXT,before TEXT,after TEXT,prev TEXT NOT NULL,mac TEXT UNIQUE)',
'CREATE TABLE IF NOT EXISTS rates(id TEXT PRIMARY KEY,n INTEGER)',
'CREATE TABLE IF NOT EXISTS nonces(id TEXT PRIMARY KEY,expires INTEGER)',
"CREATE TRIGGER IF NOT EXISTS immutable_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT,'immutable'); END",
"CREATE TRIGGER IF NOT EXISTS immutable_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT,'immutable'); END"]
const enc=new TextEncoder(),hex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('')
export const digest=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)))
export async function sign(key,s){const k=await crypto.subtle.importKey('raw',enc.encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',k,enc.encode(s)))}
const safe=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===64&&b.length===64&&[...a].reduce((d,c,i)=>d|(c.charCodeAt(0)^b.charCodeAt(i)),0)===0
const fail=(s,m)=>{throw Object.assign(new Error(m),{status:s})},json=(v,status=200,h={})=>Response.json(v,{status,headers:{'Cache-Control':'no-store',...h}})
export function callback(value,hosts){try{const u=new URL(value);return u.protocol==='https:'&&hosts.includes(u.hostname)&&!u.port&&!u.username&&!u.password&&!u.hash&&!u.search&&u.href===value}catch{return false}}
export async function api(req,e){
try{
const u=new URL(req.url),p=u.pathname,db=e.DB,now=Math.floor(Date.now()/1000),q=(sql,...args)=>db.prepare(sql).bind(...args),get=async(k,id)=>{const r=await q('SELECT data FROM records WHERE kind=? AND id=?',k,id).first();return r&&JSON.parse(r.data)}
if(p==='/api/config')return configured(e)?json({connected:true,login:new URL(loginPath,e.ORIGIN).href,mode:'oidc'}):json({connected:false,login:null})
if(!db||!e.AUDIT_KEY||e.AUDIT_KEY.length<32)return json({error:'Control plane requires configuration'},503)
const method=req.method
if(!['GET','POST'].includes(method))return json({error:'Method unavailable'},405)
if(method==='POST'&&!req.headers.get('content-type')?.startsWith('application/json'))fail(415,'JSON required')
const ip=req.headers.get('cf-connecting-ip')||'local',bucket=Math.floor(now/60)
const rate=await q('INSERT INTO rates VALUES(?,1) ON CONFLICT(id) DO UPDATE SET n=n+1 RETURNING n',bucket+'-'+await digest(ip)).first()
if(rate.n>180)fail(429,'Rate limit exceeded')
if(rate.n===1)await q('DELETE FROM rates WHERE CAST(substr(id,1,instr(id,\'-\')-1) AS INTEGER)<?',bucket-2).run()
if(p==='/api/v1/monitor-tick'&&method==='POST'){
 await runDueChecks(e)
 return json({ok:true})
}
const read=async()=>{const raw=await req.text();if(raw.length>16384)fail(413,'Request too large');try{return JSON.parse(raw)}catch{fail(400,'Invalid JSON')}}
async function record(actor,reason,kind,id,before,after,commands){
const prev=(await q('SELECT mac FROM audit ORDER BY seq DESC LIMIT 1').first())?.mac||'',values=[now,actor,reason,kind,id,JSON.stringify(before),JSON.stringify(after),prev],mac=await sign(e.AUDIT_KEY,JSON.stringify(values))
await db.batch([q("INSERT INTO audit(stamp,actor,reason,kind,target,before,after,prev,mac) VALUES(?,?,?,?,?,?,?,CASE WHEN COALESCE((SELECT mac FROM audit ORDER BY seq DESC LIMIT 1),'')=? THEN ? ELSE NULL END,?)",...values.slice(0,7),prev,prev,mac),...commands])
}
if(p==='/api/v1/status'&&method==='GET'){
 const published=(await q("SELECT id,data FROM records WHERE kind='status'").all()).results.map(r=>({id:r.id,...JSON.parse(r.data)})).filter(r=>r.public===true)
 return json(await publicMonitoring(db,published,now))
}
async function issueSession(c,initialCommands,returnTo){
let account=await get('accounts',c.sub),commands=initialCommands
if(!account&&c.sub===e.PIXILE_OWNER_SUB){account={name:c.sub,role:'Owner',status:'Active'};commands.push(q("INSERT INTO records VALUES('accounts',?,CASE WHEN NOT EXISTS(SELECT 1 FROM records WHERE kind='accounts') THEN ? ELSE NULL END)",c.sub,JSON.stringify(account)))}
if(!account||c.authTime<=(account.revokedAt||0)||account.status!=='Active'||account.role==='User')fail(403,'Admin access required')
const token=crypto.randomUUID()+crypto.randomUUID(),csrf=crypto.randomUUID()
commands.push(q('INSERT INTO sessions VALUES(?,?,?,?,?)',await digest(token),c.sub,now+3600,c.authTime,csrf))
await record(c.sub,'Verified Pixile Accounts assertion','security',c.sub,null,{event:'Sign in'},commands)
const cookie='__Host-pixile='+token+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=3600'
return returnTo?completeRedirect(returnTo,cookie):json({csrf},200,{'Set-Cookie':cookie})
}
if([loginPath,callbackPath].includes(p)){
 if(method!=='GET'||!configured(e)||u.origin!==e.ORIGIN)fail(503,'OIDC sign-in requires the configured site origin and credentials')
 if(p===loginPath)return await beginLogin(req,e,q)
 const proof=await finishLogin(req,e,q)
 // Legacy account IDs are immutable subjects from this same Pixile Accounts authority.
 if(proof.approval){
  const {token,actor,target}=proof.approval
  if(proof.sub!==e.PIXILE_OWNER_SUB||actor!==(await get('oidc-link',proof.identityKey))?.subject)fail(403,'Confirm with the original owner account')
  await q("INSERT OR REPLACE INTO records SELECT 'grant-confirmation',?,? WHERE EXISTS(SELECT 1 FROM sessions WHERE token=? AND subject=? AND expires>?)",token,JSON.stringify({target,expires:now+300}),token,actor,now).run()
  return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Identity confirmed · Pixile Control</title><link rel="stylesheet" href="/style.css"><body class="gate"><main class="gate-card"><h1>Identity confirmed</h1><a class="gate-button" href="/#roles">Choose permission level</a></main>',{headers:{'Content-Type':'text/html; charset=utf-8'}})
 }
 if(!e.PIXILE_OWNER_SUB||(proof.sub!==e.PIXILE_OWNER_SUB&&!(await get('control-grant',proof.identityKey))))fail(403,'This Pixile Account is not authorized for Control')
 const link=await get('oidc-link',proof.identityKey)
 const subject=link?.subject??proof.sub
 const commands=link?[]:[q("INSERT INTO records VALUES('oidc-link',?,?)",proof.identityKey,JSON.stringify({subject}))]
 return await issueSession({sub:subject,authTime:proof.authTime},commands,proof.returnTo)
}
if(['/api/v1/policy','/api/v1/heartbeat'].includes(p)&&method==='POST'){
const id=req.headers.get('x-service-id'),service=await get('services',id||''),secret=req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1]
if(!secret||!service||!safe(service.credentialHash,await digest(secret)))fail(401,'Service authentication required')
const b=await read()
if(p.endsWith('/heartbeat')){
 if(!Number.isFinite(b.latencyMs)||b.latencyMs<0||b.latencyMs>120000||!Number.isSafeInteger(b.requests)||b.requests<0||!Number.isSafeInteger(b.errors)||b.errors<0||b.errors>b.requests)fail(400,'Invalid telemetry')
 await q("INSERT INTO records VALUES('analytics',?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data",id+':'+Math.floor(now/60),JSON.stringify({service:id,observedAt:now,latencyMs:b.latencyMs,requests:b.requests,errors:b.errors})).run()
 return json({ok:true})
}
const account=await get('accounts',b.subject||'')
const list=async k=>(await q('SELECT id,data FROM records WHERE kind=?',k).all()).results.map(r=>({id:r.id,...JSON.parse(r.data)}))
const maintenance=(await list('status')).some(s=>applies(s,now,id))
return json({allow:!maintenance&&!!account&&account.status==='Active'&&service.status==='Active'&&!account.restrictions?.includes(id)&&Number.isInteger(b.sessionIssuedAt)&&b.sessionIssuedAt<=now&&b.sessionIssuedAt>(account.revokedAt||0),flags:Object.fromEntries(await Promise.all((await list('flags')).map(async f=>[f.id,f.status==='Active'&&(!f.betaOnly||!!account?.beta)&&(!f.targets?.length||f.targets.includes(b.subject))&&parseInt((await digest(f.id+':'+b.subject)).slice(0,8),16)%100<(f.rollout??100)]))),announcements:(await list('communications')).filter(a=>a.status==='Published'&&(!a.service||a.service===id)),maintenance:maintenance||service.status==='Maintenance'})
}
const token=req.headers.get('cookie')?.match(/(?:^|; )__Host-pixile=([^;]+)/)?.[1]
const session=token&&await q('SELECT * FROM sessions WHERE token=? AND expires>?',await digest(token),now).first(),admin=session&&await get('accounts',session.subject)
if(!session||session.verified<=(admin?.revokedAt||0))fail(401,'Sign in with Pixile Accounts')
const allowedLink=e.PIXILE_OWNER_SUB&&await get('oidc-link',await pixileIdentityKey(e.PIXILE_OWNER_SUB))
const founder=!!allowedLink&&session.subject===allowedLink.subject
const delegated=!founder&&await get('control-grant',await pixileIdentityKey(session.subject))
if(!admin||admin.status!=='Active'||!allowedLink||(!founder&&!delegated)||admin.role==='User')fail(403,'This Pixile Account is not authorized for Control')
const rights=(Object.hasOwn(roles,admin.role)?roles[admin.role]:null)||((await get('roles',admin.role))?.permissions||[])
if(p==='/api/session'&&method==='GET')return json({name:admin.name,role:admin.role,manageGrants:founder&&admin.role==='Owner',csrf:session.csrf,rights})
if(method==='POST'&&(req.headers.get('origin')!==e.ORIGIN||req.headers.get('x-csrf-token')!==session.csrf))fail(403,'Request verification failed')
if(p.startsWith('/api/grants/')){
 if(!founder||admin.role!=='Owner')fail(403,'Original owner authorization required')
 const action=p.slice('/api/grants/'.length)
 const confirmation=await get('grant-confirmation',session.token)
 if(action==='pending'&&method==='GET')return json(confirmation?.expires>now?confirmation.target:null)
 if(method!=='POST')fail(405,'POST required')
 const b=await read()
 if(action==='lookup'){
  if(typeof b.username!=='string'||!/^[a-z][a-z0-9_]{2,23}$/i.test(b.username))fail(400,'Enter a Pixile username')
  const upstream=await fetch(issuer+'/control-account',{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{Authorization:'Basic '+btoa(e.PIXILE_CLIENT_ID+':'+e.PIXILE_CLIENT_SECRET),'Content-Type':'application/json'},body:JSON.stringify({username:b.username})})
  if(!upstream.ok)fail(upstream.status===404?404:502,upstream.status===404?'Pixile account not found':'Accounts lookup unavailable')
  const target=await upstream.json()
  if(target.iss!==issuer||typeof target.sub!=='string'||!target.sub||target.sub.length>128||target.username?.toLowerCase()!==b.username.toLowerCase())fail(502,'Invalid Accounts lookup')
  if(target.sub===session.subject||target.sub===e.PIXILE_OWNER_SUB)fail(403,'You cannot change your own permissions')
  const existingLink=await get('oidc-link',await pixileIdentityKey(target.sub))
  if(existingLink&&existingLink.subject!==target.sub)fail(409,'Existing account link requires review')
  const result=await beginLogin(req,e,q,{actor:session.subject,token:session.token,target:{sub:target.sub,username:target.username}})
  return json({username:target.username,url:result.headers.get('location')},200,{'Set-Cookie':result.headers.get('set-cookie')})
 }
 const guard=q("INSERT INTO records SELECT NULL,NULL,NULL WHERE NOT EXISTS(SELECT 1 FROM sessions WHERE token=? AND expires>unixepoch()) OR (SELECT data FROM records WHERE kind='accounts' AND id=?) IS NOT ?",session.token,session.subject,JSON.stringify(admin))
 if(action==='rename'){
  if(typeof b.id!=='string'||typeof b.name!=='string'||!b.name.trim()||b.name.length>80)fail(400,'Enter a screen name up to 80 characters')
  const acct=await get('accounts',b.id)
  if(!acct)fail(404,'Account not found')
  await record(session.subject,'Updated admin screen name','admin-alias',b.id,(await get('admin-alias',b.id))??null,{name:b.name.trim()},[guard,q("INSERT OR REPLACE INTO records VALUES('admin-alias',?,?)",b.id,JSON.stringify({name:b.name.trim()}))])
  return json({ok:true})
 }
 if(action!=='assign')fail(404,'Unknown action')
 if(!confirmation||confirmation.expires<=now||confirmation.target.sub!==b.sub)fail(403,'Verify the target and confirm your password again')
 const {sub,username}=confirmation.target,key=await pixileIdentityKey(sub),old=(await get('accounts',sub))??null
 if(sub===session.subject||old?.role==='Owner'||typeof b.role!=='string'||b.role==='Owner'||(!Object.hasOwn(roles,b.role)&&!await get('roles',b.role)))fail(400,'Choose a valid delegated role')
 const next={name:username,status:'Active',...old,role:b.role,...(old?{revokedAt:now}:{})}
 await record(session.subject,'Assigned Pixile Control role','accounts',sub,old,next,[guard,
  q("INSERT INTO records SELECT NULL,NULL,NULL WHERE (SELECT data FROM records WHERE kind='grant-confirmation' AND id=?) IS NOT ? OR (SELECT data FROM records WHERE kind='accounts' AND id=?) IS NOT ?",session.token,JSON.stringify(confirmation),sub,old?JSON.stringify(old):null),
  q("DELETE FROM records WHERE kind='grant-confirmation' AND id=?",session.token),
  q("INSERT OR REPLACE INTO records VALUES('accounts',?,?)",sub,JSON.stringify(next)),
  b.role==='User'?q("DELETE FROM records WHERE kind='control-grant' AND id=?",key):q("INSERT OR REPLACE INTO records VALUES('control-grant',?,?)",key,JSON.stringify({subject:sub})),
  q('DELETE FROM sessions WHERE subject=?',sub)])
 return json({ok:true})
}
if(p==='/api/logout'&&method==='POST'){await q('DELETE FROM sessions WHERE token=?',session.token).run();return json({ok:true},200,{'Set-Cookie':'__Host-pixile=; Secure; HttpOnly; Path=/; Max-Age=0; SameSite=Strict'})}
if(p==='/api/financial'){
 if(!['Owner','Super Admin'].includes(admin.role))fail(403,'Financial administrator access required')
 const today=new Date(now*1000).toISOString().slice(0,10),year=Number(u.searchParams.get('year')||today.slice(0,4))
 if(!Number.isInteger(year)||year<1900||year>2199)fail(400,'Invalid reporting year')
 if(method==='GET'){
  const expenses=(await q("SELECT id,data FROM records WHERE kind='expense' ORDER BY id").all()).results.map(r=>({...JSON.parse(r.data),id:r.id}))
  const budget=await get('development-budget',String(year))
  return json({expenses,report:financeReport(expenses,year,today),budget,today})
 }
 const input=await read(),isBudget=input.action==='budget',kind=isBudget?'development-budget':'expense',id=isBudget?String(year):input.id
 if(typeof id!=='string'||!/^[-\w]{1,80}$/.test(id))fail(400,'Invalid expense identifier')
 const old=await get(kind,id)
 if(input.revision!==(old?.revision??0))fail(409,'This record changed. Refresh Financial and try again.')
 const next=isBudget?{cents:budgetValue(input.cents),revision:(old?.revision??0)+1}:updateExpense(old,input,today)
 const guard=q("INSERT INTO records(kind,id,data) SELECT NULL,NULL,NULL WHERE (SELECT data FROM records WHERE kind=? AND id=?) IS NOT ? OR (SELECT data FROM records WHERE kind='accounts' AND id=?) IS NOT ? OR NOT EXISTS(SELECT 1 FROM sessions WHERE token=? AND expires>unixepoch())",kind,id,old?JSON.stringify(old):null,session.subject,JSON.stringify(admin),session.token)
 const write=next?q('INSERT INTO records VALUES(?,?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data',kind,id,JSON.stringify(next)):q('DELETE FROM records WHERE kind=? AND id=?',kind,id)
 await record(session.subject,'Financial '+input.action,kind,id,old?{revision:old.revision}:null,next?{revision:next.revision}:null,[guard,write])
 return json({ok:true})
}
if(p==='/api/monitoring'&&method==='GET'){
 if(!rights.includes('services'))fail(403,'Service permission required')
 return json(await monitoringReport(db,u.searchParams.get('days')==='30'?30:7))
}
const kind=p.match(/^\/api\/records\/(\w+)$/)?.[1]
const permission=kind==='monitors'?'services':kind
if(!groups.includes(permission)||!rights.includes(permission))fail(403,'Permission required')
if(method==='GET'){
if(kind==='roles'){const custom=(await q("SELECT id,data FROM records WHERE kind='roles'").all()).results;return json([...Object.entries(roles).map(([id,permissions])=>({id,name:id,permissions,status:'Built-in'})),...custom.map(r=>({id:r.id,...JSON.parse(r.data)}))])}
if(kind==='audit')return json((await q("SELECT audit.seq,audit.stamp,audit.actor,coalesce(json_extract(alias.data,'$.name'),json_extract(acct.data,'$.name'),audit.actor) actorName,audit.reason,audit.kind,audit.target,audit.before,audit.after FROM audit LEFT JOIN records alias ON alias.kind='admin-alias' AND alias.id=audit.actor LEFT JOIN records acct ON acct.kind='accounts' AND acct.id=audit.actor ORDER BY audit.seq DESC LIMIT 500").all()).results)
return json((await q('SELECT id,data FROM records WHERE kind=? ORDER BY id',kind).all()).results.map(r=>{let d=JSON.parse(r.data);delete d.credentialHash;return {id:r.id,...d}}))
}
if(['audit','analytics'].includes(kind))fail(405,'Read only')
const {id,data,reason,rotate,revoke,outageAction,maintenanceAction,revision}=await read()
if(typeof id!=='string'||!/^[\w@.:-]{1,128}$/.test(id)||typeof reason!=='string'||!reason.trim()||reason.length>500||!data||Array.isArray(data))fail(400,'Identifier, data and reason required')
const old=await get(kind,id);let d={...old}
if(typeof data!=='object')fail(400,'Invalid configuration')
const fields={monitors:['name','url','status','showPublic','service'],accounts:['name','role','status','restrictions','beta'],services:['name','callback','status'],applications:['name','callback','status'],roles:['name','permissions'],flags:['name','status','rollout','targets','betaOnly'],communications:['name','body','service','status'],support:['name','status'],security:['name','status'],status:['name','status','public','service','startsAt','endsAt']}
if(kind==='status'&&outageAction){
 const stages=['Investigating','Identified','Monitoring','Resolved']
 if(typeof data.message!=='string'||!data.message.trim()||data.message.length>1000||!stages.includes(data.status))fail(400,'Choose a stage and enter an update of up to 1000 characters')
 if(outageAction==='report'){
  if(old||data.status!=='Investigating')fail(409,'Outage already exists or invalid initial stage')
  if(data.service!==accountsMonitor.id&&!await get('monitors',data.service))fail(400,'Choose a monitored service')
  d={type:'outage',name:data.name,service:data.service,public:data.public===true,startsAt:now,updates:[],revision:0}
 }else if(outageAction!=='update'||old?.type!=='outage'||old.status==='Resolved'||revision!==old.revision)fail(409,'Reopen the latest active outage')
 d.status=data.status
 d.updates=[...d.updates,{at:now,status:d.status,message:data.message.trim()}]
 d.revision++
 if(d.status==='Resolved')d.endsAt=now
}else if(kind==='status'&&maintenanceAction){
 if((old?.revision??0)!==revision)fail(409,'Maintenance changed. Reopen the event to edit the latest version.')
 d=changeWindow(old,data,maintenanceAction,now)
}else{
 if(kind==='status'&&old?.type==='outage')fail(400,'Use the outage tracker')
 if(kind==='status'&&old?.type==='maintenance')fail(400,'Use the maintenance editor')
 for(const [k,v] of Object.entries(data)){if(!fields[kind].includes(k))fail(400,'Unsupported field');d[k]=v}
if(kind==='monitors'){
 if(Object.hasOwn(data,'showPublic')&&typeof data.showPublic!=='boolean')fail(400,'Invalid public status setting')
 if((Object.hasOwn(data,'showPublic')&&data.showPublic!==(old?.showPublic===true)||old?.showPublic===true)&&admin.role!=='Owner')fail(403,'Owner authorization required')
 if(id===accountsMonitor.id){
  if(admin.role!=='Owner')fail(403,'Owner authorization required')
  Object.assign(d,{name:accountsMonitor.name,url:accountsMonitor.url,status:'Active'})
 }
 if(!validMonitorURL(d.url,e.MONITOR_HOSTS)||!['Active','Disabled'].includes(d.status))fail(400,'Use an approved HTTPS health URL without a query, fragment, or credentials')
 if(d.service&&(typeof d.service!=='string'||!await get('services',d.service)))fail(400,'Unknown linked service')
 if(d.showPublic===true&&!d.publicId)d.publicId=crypto.randomUUID()
}
}
if(typeof d.name!=='string'||!d.name.trim()||d.name.length>200)fail(400,'Name required')
if(d.callback&&!callback(d.callback,(e.CALLBACK_HOSTS||'').split(',')))fail(400,'Callback must match an approved HTTPS host')
if(kind==='roles'&&(id in Object.prototype||Object.hasOwn(roles,id)||!Array.isArray(d.permissions)||d.permissions.some(g=>!groups.includes(g))))fail(400,'Invalid custom role')
if(kind==='accounts'){
if(Object.hasOwn(data,'role')&&old?.role!==data.role&&await get('control-grant',await pixileIdentityKey(id)))fail(403,'Use verified role assignment')
if(id===session.subject||admin.role!=='Owner'&&(old?.role!=='User'&&old||d.role!=='User'))fail(403,'Owner authorization required')
if(!Object.hasOwn(roles,d.role)&&!(await get('roles',d.role)))fail(400,'Unknown role')
if(!['Active','Suspended','Disabled'].includes(d.status)||d.restrictions&&!Array.isArray(d.restrictions))fail(400,'Invalid account policy')
if(revoke||d.status!=='Active'||old&&old.role!==d.role)d.revokedAt=now
}
if(['services','applications'].includes(kind)&&!['Active','Disabled','Maintenance'].includes(d.status))fail(400,'Invalid service state')
if(['beta','betaOnly'].some(k=>k in d&&typeof d[k]!=='boolean')||['targets','restrictions'].some(k=>k in d&&(!Array.isArray(d[k])||d[k].some(x=>typeof x!=='string'))))fail(400,'Invalid policy fields')
if(kind==='roles'&&admin.role!=='Owner')fail(403,'Owner authorization required')
if(kind==='status'&&d.status==='Scheduled'&&(!Number.isSafeInteger(d.startsAt)||!Number.isSafeInteger(d.endsAt)||d.endsAt<=d.startsAt))fail(400,'Maintenance interval required')
if(kind==='flags'&&(!Number.isInteger(d.rollout)||d.rollout<0||d.rollout>100||d.targets&&!Array.isArray(d.targets)))fail(400,'Invalid rollout')
let issued
if(rotate){if(!['services','applications'].includes(kind))fail(400,'Invalid credential target');issued=crypto.randomUUID()+crypto.randomUUID();d.credentialHash=await digest(issued)}
const clean=v=>{if(!v)return null;let c={...v};delete c.credentialHash;return c}
let writes=[q('INSERT INTO records VALUES(?,?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data',kind,id,JSON.stringify(d))]
writes.unshift(q("INSERT INTO records(kind,id,data) SELECT NULL,NULL,NULL WHERE (SELECT data FROM records WHERE kind=? AND id=?) IS NOT ? OR (SELECT data FROM records WHERE kind='accounts' AND id=?) IS NOT ? OR NOT EXISTS(SELECT 1 FROM sessions WHERE token=? AND expires>unixepoch())",kind,id,old?JSON.stringify(old):null,session.subject,JSON.stringify(admin),session.token))
if(!Object.hasOwn(roles,admin.role))writes.unshift(q("INSERT INTO records(kind,id,data) SELECT NULL,NULL,NULL WHERE NOT EXISTS(SELECT 1 FROM records,json_each(records.data,'$.permissions') WHERE records.kind='roles' AND records.id=? AND json_each.value=?)",admin.role,permission))
if(kind==='accounts'&&old?.role==='Owner'&&(d.role!=='Owner'||d.status!=='Active'))writes.push(q("INSERT INTO records(kind,id,data) SELECT NULL,NULL,NULL WHERE NOT EXISTS(SELECT 1 FROM records WHERE kind='accounts' AND json_extract(data,'$.role')='Owner' AND json_extract(data,'$.status')='Active')"))
await record(session.subject,reason,kind,id,clean(old),{...clean(d),...(rotate?{credentialRotated:true}:{})},writes)
return json({ok:true,...(issued?{credential:issued}:{})})
}catch(err){return json({error:err.status?err.message:'Transaction rejected'},err.status||409)}
}
