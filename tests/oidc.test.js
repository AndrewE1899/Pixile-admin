import test from 'node:test'
import assert from 'node:assert/strict'
import {SignJWT,generateKeyPair,exportJWK,base64url} from 'jose'
import {route} from '../src/http.js'
import {api} from '../src/core.js'
import {database} from '../src/sqlite.js'
import {issuer,returnPage} from '../src/oidc.js'

test('Local OIDC round trips use browser binding, PKCE, signature validation and existing grants',async t=>{
 const origin='https://admin.pixile.co',client='test-control'
 const env={ORIGIN:origin,PIXILE_OWNER_SUB:'existing',PIXILE_CLIENT_ID:client,PIXILE_CLIENT_SECRET:'fixture',AUDIT_KEY:'x'.repeat(32),DB:database(':memory:')}
 const saved={name:'Existing developer',role:'Developer',status:'Active'}
 env.DB.sql.prepare('INSERT INTO records VALUES(?,?,?)').run('accounts','existing',JSON.stringify(saved))
 const keys=await generateKeyPair('RS256'),jwk={...await exportJWK(keys.publicKey),kid:'test'}
 let request,alter={},invalidCode=false
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(url.endsWith('openid-configuration'))return Response.json({issuer,authorization_endpoint:issuer+'/authorize',token_endpoint:issuer+'/token',jwks_uri:issuer+'/jwks'})
  if(url.endsWith('/control-account'))return Response.json({iss:issuer,sub:'member',username:'Member'})
  if(url.endsWith('/jwks'))return Response.json({keys:[jwk]})
  assert.equal(url,issuer+'/token')
  assert.equal(options.headers.get('authorization'),'Basic '+btoa(client+':fixture'))
  assert.equal(options.body.get('redirect_uri'),origin+'/api/auth/callback')
  assert.equal(options.body.get('code'),'test-code')
  assert.equal(base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(options.body.get('code_verifier'))))),request.get('code_challenge'))
  if(invalidCode)return Response.json({error:'invalid_grant'},{status:400})
  const now=Math.floor(Date.now()/1000)
  const token=await new SignJWT({iss:issuer,sub:'existing',aud:client,exp:now+60,iat:now,preferred_username:'Real_AndrewE',nonce:request.get('nonce'),...alter}).setProtectedHeader({alg:'RS256',kid:'test'}).sign(keys.privateKey)
  return Response.json({id_token:token})
 })
 async function flow(overrides={}){
  alter=overrides
  const start=await api(new Request(origin+'/api/auth/login?returnTo='+encodeURIComponent('/?view=all#accounts')),env)
  assert.equal(start.status,303);request=new URL(start.headers.get('location')).searchParams
  assert.equal(request.get('code_challenge_method'),'S256');assert.equal(request.get('scope'),'openid profile');assert.equal(request.get('prompt'),null);assert.equal(request.has('max_age'),false);assert.equal(request.has('claims'),false)
  const url=origin+'/api/auth/callback?code=test-code&state='+request.get('state')
  assert.equal((await api(new Request(url),env)).status,400)
  const cb=()=>route(new Request(url,{headers:{cookie:start.headers.get('set-cookie').split(';')[0]}}),env,{})
  const r=await cb();if(r.status===403)assert.match(await r.clone().text(),/<h1>Access denied<\/h1>/);assert.equal((await cb()).status,400);return r
 }
 env.DB.sql.prepare('INSERT INTO records VALUES(?,?,?)').run('accounts','unknown',JSON.stringify({...saved,role:'Owner'}))
 for(let i=0;i<2;i++){
  const r=await flow();assert.equal(r.status,303);assert.equal(r.headers.get('location'),'/?view=all#accounts')
  const session=await api(new Request(origin+'/api/session',{headers:{cookie:r.headers.getSetCookie()[0].split(';')[0]}}),env)
  assert.equal((await session.json()).role,'Developer')
 }
 for(const [claims,status] of [[{aud:'other'},401],[{nonce:'wrong'},401],[{iss:issuer+'/other'},401],[{exp:1},401],[{sub:'unknown'},403]])assert.equal((await flow(claims)).status,status,JSON.stringify(claims))
 assert.equal(env.DB.sql.prepare("SELECT count(*) n FROM records WHERE kind='oidc-link'").get().n,1)
 env.DB=database(':memory:')
 delete env.PIXILE_OWNER_SUB
 assert.equal((await flow()).status,403)
 env.PIXILE_OWNER_SUB='existing'
 assert.equal((await flow({amr:['pwd'],auth_time:1})).status,303)
 assert.equal(JSON.parse(env.DB.sql.prepare("SELECT data FROM records WHERE kind='accounts'").get().data).role,'Owner')
 const owner=await flow(),cookie=owner.headers.getSetCookie()[0].split(';')[0]
 const call=(path,body,csrf)=>api(new Request(origin+path,{method:body?'POST':'GET',headers:{cookie,origin,'content-type':'application/json','x-csrf-token':csrf||''},body:body&&JSON.stringify(body)}),env)
 const {csrf}=await (await call('/api/session')).json()
 const save=()=>call('/api/grants/assign',{sub:'member',role:'Developer'},csrf)
 assert.equal((await save()).status,403)
 async function confirm(claims){
  const start=await call('/api/grants/lookup',{username:'Member'},csrf)
  assert.equal(start.status,200)
  request=new URL((await start.json()).url).searchParams
  assert.equal(request.get('prompt'),'login')
  alter=claims
  return api(new Request(origin+'/api/auth/callback?code=test-code&state='+request.get('state'),{headers:{cookie:start.headers.get('set-cookie').split(';')[0]}}),env)
 }
 assert.equal((await confirm({})).status,403)
 assert.equal((await confirm({sub:'member',auth_time:Math.floor(Date.now()/1000)})).status,403)
 assert.equal((await confirm({auth_time:Math.floor(Date.now()/1000)})).status,200)
 assert.equal((await save()).status,200)
 assert.equal((await save()).status,403)
 const member=await flow({sub:'member',iat:Math.floor(Date.now()/1000)})
 assert.equal(member.status,303)
 const delegated=await api(new Request(origin+'/api/session',{headers:{cookie:member.headers.getSetCookie()[0].split(';')[0]}}),env)
 assert.equal((await delegated.json()).role,'Developer')
 assert.equal((await call('/api/grants/rename',{id:'existing',name:'Andrew'},csrf)).status,200)
 const log=await (await call('/api/records/audit')).json()
 assert.equal(log[0].actor,'existing');assert.equal(log[0].actorName,'Andrew')
 invalidCode=true
 assert.equal((await flow()).status,401)
 for(const path of ['//external.example','/a/..//external.example','https://external.example','/api/auth/login'])assert.equal(returnPage(path,origin),'/')
})
