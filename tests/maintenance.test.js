import test from 'node:test'
import assert from 'node:assert/strict'
import {api,digest} from '../src/core.js'
import {pixileIdentityKey} from '../src/oidc.js'
import {database} from '../src/sqlite.js'
import {sampleMonitors,monitoringReport} from '../src/monitor.js'
test('Owner manages published maintenance, while probes retain raw and adjusted evidence',async t=>{
 const origin='https://admin.pixile.co',db=database(':memory:'),now=Math.floor(Date.now()/1000)
 const e={DB:db,ORIGIN:origin,AUDIT_KEY:'a'.repeat(40),PIXILE_OWNER_SUB:'owner'}
 const insert=(kind,id,data)=>db.sql.prepare('INSERT INTO records VALUES(?,?,?)').run(kind,id,JSON.stringify(data))
 insert('accounts','owner',{name:'Owner',role:'Owner',status:'Active'})
 insert('oidc-link',await pixileIdentityKey('owner'),{subject:'owner'})
 db.sql.prepare('INSERT INTO sessions VALUES(?,?,?,?,?)').run(await digest('s'),'owner',now+3600,now-60,'csrf')
 const action=(maintenanceAction,revision,data={},id='window',authenticated=true)=>api(new Request(origin+'/api/records/status',{method:'POST',headers:{origin,'Content-Type':'application/json',...(authenticated?{cookie:'__Host-pixile=s','X-CSRF-Token':'csrf'}:{})},body:JSON.stringify({id,maintenanceAction,revision,data,reason:'Maintenance '+maintenanceAction})}),e)
 const feed=async()=>await(await api(new Request(origin+'/api/v1/status'),e)).json()
 const fields={name:'Network upgrade',impact:'Brief interruption',description:'Routine upgrade',targets:['studio','api'],startsAt:now+1800,endsAt:now+3600,public:false}
 assert.equal((await action('save',0,fields,'window',false)).status,401)
 assert.equal((await action('save',0,fields)).status,200);assert.equal((await feed()).maintenance.length,0)
 insert('monitors','studio',{name:'Studio',url:'https://studio.pixile.co/health',showPublic:true,publicId:'public-studio',status:'Active'})
 assert.equal((await action('save',1,{...fields,public:true,startsAt:now+1200})).status,200)
 assert.equal((await action('start',1)).status,409)
 const [upcoming]=(await feed()).maintenance
 assert.equal(upcoming.phase,'Upcoming');assert.deepEqual(upcoming.serviceIds,['public-studio']);assert.equal(upcoming.startsAt,now+1200)
 assert.equal((await action('start',2)).status,200);assert.equal((await feed()).maintenance[0].phase,'Ongoing')
 assert.equal((await action('extend',3,{endsAt:now+7200})).status,200)
 assert.equal((await feed()).maintenance[0].endsAt,now+7200)
 t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:503}))
 await sampleMonitors(e,now+20)
 let m=(await monitoringReport(db,7)).monitors.find(m=>m.id==='studio')
 assert.equal(m.latest.planned,true);assert.equal(m.successes,0);assert.equal(m.checks,1);assert.equal(m.adjustedChecks,0)
 assert.equal((await action('complete',4)).status,200);assert.equal((await feed()).maintenance[0].phase,'Completed')
 await sampleMonitors(e,now+320);m=(await monitoringReport(db,7)).monitors.find(m=>m.id==='studio')
 assert.equal(m.latest.planned,false);assert.equal(m.checks,2);assert.equal(m.adjustedChecks,1);assert.equal(m.adjustedSuccesses,0)
 assert.equal((await action('save',0,{...fields,public:true},'other')).status,200)
 assert.equal((await action('cancel',1,{},'other')).status,200)
 assert.equal((await feed()).incidents.length,0)
 assert.equal(db.sql.prepare("SELECT count(*) n FROM audit WHERE kind='status'").get().n,7)
})

test('Manual outages append updates, reject stale writes and publish only scoped records',async()=>{
 const origin='https://admin.pixile.co',db=database(':memory:'),now=Math.floor(Date.now()/1000)
 const e={DB:db,ORIGIN:origin,AUDIT_KEY:'a'.repeat(40),PIXILE_OWNER_SUB:'owner'}
 const insert=(kind,id,data)=>db.sql.prepare('INSERT INTO records VALUES(?,?,?)').run(kind,id,JSON.stringify(data))
 insert('accounts','owner',{name:'Owner',role:'Owner',status:'Active'})
 insert('oidc-link',await pixileIdentityKey('owner'),{subject:'owner'})
 db.sql.prepare('INSERT INTO sessions VALUES(?,?,?,?,?)').run(await digest('s'),'owner',now+3600,now-60,'csrf')
 const write=(id,outageAction,revision,data)=>api(new Request(origin+'/api/records/status',{method:'POST',headers:{origin,'Content-Type':'application/json',cookie:'__Host-pixile=s','X-CSRF-Token':'csrf'},body:JSON.stringify({id,outageAction,revision,data,reason:'Service update'})}),e)
 const feed=async()=> (await (await api(new Request(origin+'/api/v1/status'),e)).json()).incidents
 for(const visible of [true,false]){
  const id=String(visible)
  insert('monitors',id,{name:'Service',url:'https://test.pixile.co/',status:'Active',publicId:'public-'+id,showPublic:visible})
  assert.equal((await write(id,'report',0,{name:'Unavailable',status:'Investigating',public:true,service:id,message:'Investigating failures'})).status,200)
 }
 assert.equal((await feed()).length,1)
 assert.deepEqual((await feed())[0].serviceIds,['public-true'])
 const data={status:'Resolved',message:'Service restored'}
 assert.equal((await write('true','update',0,data)).status,409)
 assert.equal((await write('true','update',1,data)).status,200)
 assert.deepEqual((await feed())[0].updates.map(u=>u.status),['Investigating','Resolved'])
 assert.equal((await write('true','update',2,data)).status,409)
})
