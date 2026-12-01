import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {route} from '../src/http.js'
import {database} from '../src/sqlite.js'
import {digest} from '../src/core.js'
import {pixileIdentityKey} from '../src/oidc.js'
test('Dashboard HTML and script require an active allowlisted session',async()=>{
 const env={DB:database(':memory:'),AUDIT_KEY:'k'.repeat(32),PIXILE_OWNER_SUB:'owner'}
 const assets={'/':readFileSync('public/index.html','utf8'),'/app.js':readFileSync('public/app.js','utf8')}
 const get=(path,cookie)=>route(new Request('https://admin.pixile.co'+path,{headers:cookie?{cookie:'__Host-pixile='+cookie}:{}}),env,assets)
 for(const token of [null,'expired']){
  const response=await get('/',token),body=await response.text()
  assert.match(body,/Sign in with Pixile Account/);assert.doesNotMatch(body,/sidebar|app\.js|ample workspace/)
  assert.equal((await get('/app.js',token)).status,401)
 }
 const db=env.DB.sql,add=(kind,id,obj)=>db.prepare('INSERT INTO records VALUES(?,?,?)').run(kind,id,JSON.stringify(obj))
 for(const sub of ['owner','other']){
  add('accounts',sub,{name:sub,role:'Owner',status:'Active'})
  db.prepare('INSERT INTO sessions VALUES(?,?,?,?,?)').run(await digest(sub),sub,Math.floor(Date.now()/1000)+1000,1,'csrf')
 }
 add('oidc-link',await pixileIdentityKey('owner'),{subject:'owner'})
 const denied=await get('/','other');assert.equal(denied.status,403);assert.match(await denied.text(),/Access denied/)
 assert.equal((await get('/app.js','other')).status,403)
 const allowed=await get('/','owner');assert.match(await allowed.text(),/id="sidebar"/);assert.match(allowed.headers.get('cache-control'),/no-store/)
 assert.equal((await get('/app.js','owner')).status,200)
})
