import test from 'node:test'
import assert from 'node:assert/strict'
import {SignJWT,generateKeyPair,exportJWK,base64url} from 'jose'
import {api} from '../src/core.js'
import {database} from '../src/sqlite.js'
import {issuer,returnPage} from '../src/oidc.js'

test('Local OIDC round trips use browser binding, PKCE, signature validation and existing grants',async t=>{
 const origin='https://admin.pixile.co',client='test-control'
 const env={ORIGIN:origin,PIXILE_CLIENT_ID:client,PIXILE_CLIENT_SECRET:'fixture',AUDIT_KEY:'x'.repeat(32),DB:database(':memory:')}
 const saved={name:'Existing developer',role:'Developer',status:'Active'}
 env.DB.sql.prepare('INSERT INTO records VALUES(?,?,?)').run('accounts','existing',JSON.stringify(saved))
 const keys=await generateKeyPair('RS256'),jwk={...await exportJWK(keys.publicKey),kid:'test'}
 let request,alter={}
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(url.endsWith('openid-configuration'))return Response.json({issuer,authorization_endpoint:issuer+'/authorize',token_endpoint:issuer+'/token',jwks_uri:issuer+'/jwks'})
  if(url.endsWith('/jwks'))return Response.json({keys:[jwk]})
  assert.equal(url,issuer+'/token')
  assert.equal(options.headers.authorization,'Basic '+btoa(client+':fixture'))
  assert.equal(options.body.get('redirect_uri'),origin+'/api/auth/callback')
  assert.equal(options.body.get('code'),'test-code')
  assert.equal(base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(options.body.get('code_verifier'))))),request.get('code_challenge'))
  const now=Math.floor(Date.now()/1000)
  const token=await new SignJWT({iss:issuer,sub:'existing',aud:client,exp:now+60,iat:now,auth_time:now,amr:['mfa'],nonce:request.get('nonce'),...alter}).setProtectedHeader({alg:'RS256',kid:'test'}).sign(keys.privateKey)
  return Response.json({id_token:token})
 })
 async function flow(overrides={}){
  alter=overrides
  const start=await api(new Request(origin+'/api/auth/login?returnTo='+encodeURIComponent('/?view=all#accounts')),env)
  assert.equal(start.status,303);request=new URL(start.headers.get('location')).searchParams
  assert.equal(request.get('code_challenge_method'),'S256');assert.equal(request.get('scope'),'openid profile');assert.equal(request.get('prompt'),null)
  const url=origin+'/api/auth/callback?code=test-code&state='+request.get('state')
  assert.equal((await api(new Request(url),env)).status,400)
  const cb=()=>api(new Request(url,{headers:{cookie:start.headers.get('set-cookie').split(';')[0]}}),env)
  const r=await cb();assert.equal((await cb()).status,400);return r
 }
 for(let i=0;i<2;i++){
  const r=await flow();assert.equal(r.status,303);assert.equal(r.headers.get('location'),'/?view=all#accounts')
  const session=await api(new Request(origin+'/api/session',{headers:{cookie:r.headers.getSetCookie()[0].split(';')[0]}}),env)
  assert.equal((await session.json()).role,'Developer')
 }
 for(const [claims,status] of [[{aud:'other'},401],[{nonce:'wrong'},401],[{iss:issuer+'/other'},401],[{exp:1},401],[{amr:['pwd']},403],[{sub:'unknown'},403]])assert.equal((await flow(claims)).status,status,JSON.stringify(claims))
 assert.equal(env.DB.sql.prepare("SELECT count(*) n FROM records WHERE kind='oidc-link'").get().n,1)
 for(const path of ['//external.example','/a/..//external.example','https://external.example','/api/auth/login'])assert.equal(returnPage(path,origin),'/')
})
