import {availability} from "../src/monitor.js"
import test from 'node:test'
import assert from 'node:assert/strict'
import {database} from '../src/sqlite.js'
import {sampleMonitors,monitoringReport,validMonitorURL} from '../src/monitor.js'

test('Monitoring allows only approved HTTPS endpoints and rejects credentials and redirect targets',()=>{
 assert.ok(validMonitorURL('https://study.pixile.co/health'))
 assert.ok(validMonitorURL('https://app.example.org/health','app.example.org'))
 for(const url of ['http://study.pixile.co/', 'https://pixile.co.evil.example/', 'https://127.0.0.1/', 'https://x@pixile.co/', 'https://pixile.co/?token=hidden','https://pixile.co:999/'])assert.equal(validMonitorURL(url),false)
})
test('Persists actual samples, deduplicates checks and computes observed availability',async t=>{
 const db=database(':memory:'),env={DB:db,PIXILE_CLIENT_ID:'fixture',PIXILE_CLIENT_SECRET:'test'}
 const now=Math.floor(Date.now()/1000),start=now-300
 const service={name:'Example',url:'https://studio.pixile.co/health',status:'Active'}
 db.sql.prepare("INSERT INTO records VALUES('monitors','studio',?)").run(JSON.stringify(service))
 let code=200,timestamp=start,requests=0
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  requests++;assert.equal(options.redirect,'manual')
  if(url.endsWith('/control-metrics')){
   assert.ok(options.headers.Authorization);return Response.json({observedAt:timestamp,activeDefinition:'valid_session',totalAccounts:8,activeUsers:3})
  }
  assert.equal(options.headers.Authorization,undefined)
  return new Response(null,{status:url===service.url?code:200})
 })
 await sampleMonitors(env,start);await sampleMonitors(env,start)
 assert.equal(requests,3)
 timestamp=now;code=302;await sampleMonitors(env,now)
 const report=await monitoringReport(db,7),m=report.monitors.find(x=>x.id==='studio')
 assert.equal(m.checks,2);assert.equal(m.successes,1);assert.equal(m.latest.ok,false);assert.equal(m.latest.httpStatus,302)
 assert.equal(report.history.at(-1).activeUsers,3)
 t.mock.method(globalThis,'fetch',async()=>{throw Error('Timeout')})
 await sampleMonitors(env,now+300)
 assert.equal((await monitoringReport(db,7)).monitors.find(x=>x.id==='studio').latest.httpStatus,0)
})
test('Reported intervals include gaps, stop at resolution and count overlapping failures once',()=>{
 const probes=[{observedAt:100,ok:true},{observedAt:200,ok:false,planned:true},{observedAt:900,ok:true}]
 const reports=[{startsAt:150,endsAt:550},{startsAt:450,endsAt:600},{startsAt:950}]
 assert.deepEqual(availability(probes,reports,120,1000),{knownSeconds:580,upSeconds:80,adjustedSeconds:280,adjustedUpSeconds:80})
 assert.deepEqual(availability([],reports,951,960),{knownSeconds:9,upSeconds:0,adjustedSeconds:9,adjustedUpSeconds:0})
})
