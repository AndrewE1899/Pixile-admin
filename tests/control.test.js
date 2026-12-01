import test from 'node:test'
import assert from 'node:assert/strict'
import {api,sign,digest,callback} from '../src/core.js'
import {pixileIdentityKey} from '../src/oidc.js'
import {database} from '../src/sqlite.js'
const origin='https://admin.pixile.co'
test('Identity, administrative authorization, policy enforcement, and audit integrity',async()=>{
 const e={ORIGIN:origin,DB:database(':memory:'),BRIDGE_KEY:'a'.repeat(40),AUDIT_KEY:'b'.repeat(40),PIXILE_OWNER_SUB:'founder',CALLBACK_HOSTS:'app.pixile.co'}
 const call=(path,body,headers={})=>api(new Request(origin+path,{method:body?'POST':'GET',headers:{origin,'content-type':'application/json',...headers},body:body&&JSON.stringify(body)}),e)
 assert.equal((await call('/api/records/accounts')).status,401)
 let now=Math.floor(Date.now()/1000)
 const auth={cookie:'__Host-pixile=owner-session','x-csrf-token':'csrf'}
 const insert=e.DB.sql.prepare('INSERT INTO records VALUES(?,?,?)')
 insert.run('accounts','founder',JSON.stringify({name:'Owner',role:'Owner',status:'Active'}))
 insert.run('oidc-link',await pixileIdentityKey('founder'),JSON.stringify({subject:'founder'}))
 e.DB.sql.prepare('INSERT INTO sessions VALUES(?,?,?,?,?)').run(await digest('owner-session'),'founder',now+3600,now-600,'csrf')
 const put=(kind,id,data,extras={},headers=auth)=>call('/api/records/'+kind,{id,data,reason:'Policy test',...extras},headers)
 const account={name:'Pat',role:'User',status:'Active'}
 assert.equal((await put('accounts','founder',account)).status,403)
 assert.equal((await put('accounts','pat',account,{}, {...auth,origin:'https://elsewhere.example'})).status,403)
 assert.equal((await put('accounts','pat',account)).status,200)
 const service=await put('services','studio',{name:'Studio',status:'Active'},{rotate:true});assert.equal(service.status,200)
 const cred=(await service.json()).credential
 const policy=async()=>await(await call('/api/v1/policy',{subject:'pat',sessionIssuedAt:now},{'x-service-id':'studio',authorization:'Bearer '+cred})).json()
 assert.equal((await policy()).allow,true)
 assert.equal((await put('accounts','pat',{restrictions:['studio']})).status,200);assert.equal((await policy()).allow,false)
 await put('accounts','pat',{restrictions:[],status:'Suspended'});assert.equal((await policy()).allow,false)
 await put('accounts','pat',{status:'Active'},{revoke:true});assert.equal((await policy()).allow,false)
 const audit=await(await call('/api/records/audit',undefined,auth)).json()
 assert.ok(audit.length>=5);assert.ok(!JSON.stringify(audit).includes(cred))
 assert.throws(()=>e.DB.sql.exec('DELETE FROM audit'))
 let prev='';for(const a of e.DB.sql.prepare('SELECT * FROM audit ORDER BY seq').all()){assert.equal(a.prev,prev);prev=await sign(e.AUDIT_KEY,JSON.stringify([a.stamp,a.actor,a.reason,a.kind,a.target,a.before,a.after,a.prev]));assert.equal(prev,a.mac)}
 const changed=await put('services','studio',{},{rotate:true});assert.equal(changed.status,200);assert.equal((await policy()).error,'Service authentication required')
 await put('accounts','dev',{name:'Dev',role:'Developer',status:'Active'})
 e.DB.sql.prepare('INSERT INTO sessions VALUES(?,?,?,?,?)').run(await digest('other-session'),'dev',now+3600,now+1,'csrf')
 assert.equal((await call('/api/session',undefined,{cookie:'__Host-pixile=other-session'})).status,403)
 assert.equal((await put('accounts','pat',{name:'Other'})).status,200)
})
test('Callback registration uses exact, canonical HTTPS destinations',()=>{
 const hosts=['studio.pixile.co'];assert.ok(callback('https://studio.pixile.co/callback',hosts))
 for(const url of ['http://studio.pixile.co/cb','https://studio.pixile.co.evil.invalid/cb','https://a@studio.pixile.co/cb','https://studio.pixile.co/cb#x','https://studio.pixile.co:8443/cb'])assert.equal(callback(url,hosts),false)
})

test('Public status only projects opted-in monitors, measured data and published incident scope', async () => {
 const now=Math.floor(Date.now()/1000)
 const DB=database(':memory:')
 const e={ORIGIN:origin,DB,AUDIT_KEY:'a'.repeat(40),PIXILE_OWNER_SUB:'owner'}
 const put=DB.sql.prepare('INSERT INTO records VALUES(?,?,?)')
 const seed=(kind,id,value)=>put.run(kind,id,JSON.stringify(value))
 seed('accounts','owner',{name:'Owner',role:'Owner',status:'Active'})
 seed('oidc-link',await pixileIdentityKey('owner'),{subject:'owner'})
 DB.sql.prepare('INSERT INTO sessions VALUES(?,?,?,?,?)').run(await digest('test-session'),'owner',now+3600,now-60,'csrf')
 const get=(path='/api/v1/status')=>api(new Request(origin+path),e)
 const save=(id,data)=>api(new Request(origin+'/api/records/monitors',{method:'POST',
  headers:{origin,'content-type':'application/json',cookie:'__Host-pixile=test-session','x-csrf-token':'csrf'},
  body:JSON.stringify({id,data,reason:'Test explicit publication'})}),e)
 const monitor={name:'Studio',url:'https://studio.pixile.co/health',status:'Active'}
 assert.equal((await save('internal-studio',monitor)).status,200)
 seed('probe','studio-1',{service:'internal-studio',url:monitor.url,observedAt:now-60,ok:true,latencyMs:42,httpStatus:200})
 seed('probe','studio-2',{service:'internal-studio',url:monitor.url,observedAt:now-300,ok:false,latencyMs:53,httpStatus:503})
 seed('account-metric','recent',{observedAt:now,totalAccounts:9,activeUsers:2})
 seed('status','public',{name:'Studio upgrade',status:'Scheduled',public:true,service:'internal-studio',startsAt:now,endsAt:now+120})
 seed('status','private',{name:'Private incident',status:'Open'})
 assert.equal((await get('/api/monitoring')).status,401)
 let response=await get()
 assert.equal(response.status,200)
 assert.deepEqual((await response.json()).services,[])
 assert.equal((await save('internal-studio',{showPublic:true})).status,200)
 const payload=await (await get()).json()
 const [studio]=payload.services
 assert.match(studio.id,/^[a-f0-9-]{36}$/)
 assert.deepEqual(studio,{id:studio.id,name:'Studio',ok:true,observedAt:now-60,latencyMs:42,uptime:50,windowSeconds:604800,checks:2})
 assert.deepEqual(payload.incidents,[{id:'public',name:'Studio upgrade',status:'Scheduled',startsAt:now,endsAt:now+120,serviceIds:[studio.id]}])
 assert.doesNotMatch(JSON.stringify(payload),/pixile\.co|internal-studio|totalAccounts|Private incident|httpStatus/)
 assert.equal((await save('pixile-accounts',{showPublic:true})).status,200)
 assert.equal((await (await get()).json()).services.find(s=>s.name==='Pixile Accounts').ok,null)
 assert.equal((await save('internal-studio',{showPublic:false})).status,200)
 assert.equal((await (await get()).json()).services.some(s=>s.id===studio.id),false)
 assert.equal((await save('internal-studio',{showPublic:true,url:'https://studio.pixile.co/new-health'})).status,200)
 const updated=(await (await get()).json()).services.find(s=>s.id===studio.id)
 assert.equal(updated.ok,null)
 assert.equal(updated.observedAt,null)
})
