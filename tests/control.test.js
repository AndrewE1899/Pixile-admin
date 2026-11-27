import test from 'node:test'
import assert from 'node:assert/strict'
import {api,sign,callback} from '../src/core.js'
import {database} from '../src/sqlite.js'
const origin='https://admin.pixile.co'
test('Identity, administrative authorization, policy enforcement, and audit integrity',async()=>{
 const e={ORIGIN:origin,DB:database(':memory:'),BRIDGE_KEY:'a'.repeat(40),AUDIT_KEY:'b'.repeat(40),INITIAL_OWNER:'founder',CALLBACK_HOSTS:'app.pixile.co'}
 const call=(path,body,headers={})=>api(new Request(origin+path,{method:body?'POST':'GET',headers:{origin,'content-type':'application/json',...headers},body:body&&JSON.stringify(body)}),e)
 assert.equal((await call('/api/records/accounts')).status,401)
 let now=Math.floor(Date.now()/1000)
 async function exchange(sub,assurance='passkey'){
 const claims=JSON.stringify({sub,assurance,authTime:now,aud:origin,nonce:crypto.randomUUID()})
 return {claims,signature:await sign(e.BRIDGE_KEY,claims)}
 }
 assert.equal((await call('/api/session/exchange',await exchange('stranger'))).status,403)
 assert.equal((await call('/api/session/exchange',await exchange('founder','password'))).status,403)
 const proof=await exchange('founder'),r=await call('/api/session/exchange',proof);assert.equal(r.status,200)
 const auth={cookie:r.headers.get('set-cookie').split(';')[0],'x-csrf-token':(await r.json()).csrf}
 assert.equal((await call('/api/session/exchange',proof)).status,409)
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
 assert.ok(audit.length>=6);assert.ok(!JSON.stringify(audit).includes(cred))
 assert.throws(()=>e.DB.sql.exec('DELETE FROM audit'))
 let prev='';for(const a of e.DB.sql.prepare('SELECT * FROM audit ORDER BY seq').all()){assert.equal(a.prev,prev);prev=await sign(e.AUDIT_KEY,JSON.stringify([a.stamp,a.actor,a.reason,a.kind,a.target,a.before,a.after,a.prev]));assert.equal(prev,a.mac)}
 const changed=await put('services','studio',{},{rotate:true});assert.equal(changed.status,200);assert.equal((await policy()).error,'Service authentication required')
 await put('accounts','dev',{name:'Dev',role:'Developer',status:'Active'})
 const dr=await call('/api/session/exchange',await exchange('dev'));const dh={cookie:dr.headers.get('set-cookie').split(';')[0],'x-csrf-token':(await dr.json()).csrf}
 assert.equal((await put('accounts','pat',{role:'Owner'},{},dh)).status,403)
 e.DB.sql.exec('UPDATE sessions SET verified=verified-301')
 assert.equal((await put('accounts','pat',{name:'Other'})).status,403)
})
test('Callback registration uses exact, canonical HTTPS destinations',()=>{
 const hosts=['studio.pixile.co'];assert.ok(callback('https://studio.pixile.co/callback',hosts))
 for(const url of ['http://studio.pixile.co/cb','https://studio.pixile.co.evil.invalid/cb','https://a@studio.pixile.co/cb','https://studio.pixile.co/cb#x','https://studio.pixile.co:8443/cb'])assert.equal(callback(url,hosts),false)
})
