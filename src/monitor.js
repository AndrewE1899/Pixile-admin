import {isWindow,applies,phase,targetsOf} from './maintenance.js'
const interval=300
const retention=30*86400
const accountsURL='https://accounts.pixile.co/pixile/control-metrics'
export const accountsMonitor={id:'pixile-accounts',name:'Pixile Accounts',url:'https://accounts.pixile.co/pixile/.well-known/openid-configuration'}
export function validMonitorURL(value,extra=''){
 try{
  const u=new URL(value)
  const approved=u.hostname==='pixile.co'||u.hostname.endsWith('.pixile.co')||extra.split(',').map(h=>h.trim()).includes(u.hostname)
  return approved&&u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&!u.search&&!u.hash&&u.href===value&&value.length<=1024
 }catch{return false}
}
const encode=s=>new URLSearchParams({v:s}).toString().slice(2)
async function fetchCheck(url,headers,parse){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6500),start=Date.now()
 try{
  const response=await fetch(url,{headers,redirect:'manual',signal:controller.signal,cache:'no-store'})
  const latencyMs=Date.now()-start
  if(parse&&response.ok)return {status:response.status,latencyMs,body:await response.json()}
  if(response.body)await response.body.cancel()
  return {status:response.status,latencyMs}
 }catch{return {status:0,latencyMs:Date.now()-start}}
 finally{clearTimeout(timer)}
}
async function configuredMonitors(db){
 const rows=(await db.prepare("SELECT id,data FROM records WHERE kind='monitors' ORDER BY id").all()).results
 const monitors=rows.map(r=>({...JSON.parse(r.data),id:r.id}))
 const builtin=monitors.find(m=>m.id===accountsMonitor.id)
 return [{...builtin,...accountsMonitor},...monitors.filter(m=>m.id!==accountsMonitor.id&&m.status!=='Disabled')]
}
async function save(db,kind,id,value){
 await db.prepare('INSERT INTO records VALUES(?,?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data').bind(kind,id,JSON.stringify(value)).run()
}
export async function runDueChecks(e){
 const now=Math.floor(Date.now()/1000)
 const slot=await e.DB.prepare("INSERT INTO records VALUES('monitor-clock','tick',?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data WHERE CAST(records.data AS INTEGER)<=? RETURNING id").bind(String(now),now-60).first()
 if(slot)await sampleMonitors(e,now)
}
export async function sampleMonitors(e,now=Math.floor(Date.now()/1000)){
 const started=Date.now(),db=e.DB,monitors=await configuredMonitors(db)
 async function claim(id){
  return db.prepare("INSERT INTO records VALUES('monitor-clock',?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data WHERE CAST(records.data AS INTEGER)<=? RETURNING id").bind(id,String(now),now-interval).first()
 }
 const windows=(await db.prepare("SELECT data FROM records WHERE kind='status'").all()).results.map(r=>JSON.parse(r.data)).filter(isWindow)
 async function check(m){
  if(!validMonitorURL(m.url,e.MONITOR_HOSTS)||!await claim(m.id+'|'+m.url))return
  const observedAt=now+Math.floor((Date.now()-started)/1000)
  const {status,latencyMs}=await fetchCheck(m.url,{},false)
  await save(db,'probe',m.id+'|'+now,{service:m.id,url:m.url,observedAt,planned:windows.some(w=>applies(w,observedAt,m.id,m.service)),httpStatus:status,ok:status>=200&&status<300,latencyMs})
 }
 // Four concurrent probes keep long-running checks within the Worker connection budget.
 for(let i=0;i<monitors.length;i+=4)await Promise.all(monitors.slice(i,i+4).map(check))
 if(await claim('aggregate')){
  if(e.PIXILE_CLIENT_ID&&e.PIXILE_CLIENT_SECRET){
   const headers={Authorization:'Basic '+btoa(encode(e.PIXILE_CLIENT_ID)+':'+encode(e.PIXILE_CLIENT_SECRET)),Accept:'application/json'}
   const {body}=await fetchCheck(accountsURL,headers,true)
   if(body?.activeDefinition==='valid_session'&&Number.isSafeInteger(body.totalAccounts)&&body.totalAccounts>=0&&Number.isSafeInteger(body.activeUsers)&&body.activeUsers>=0&&body.activeUsers<=body.totalAccounts&&Number.isInteger(body.observedAt)&&Math.abs(now-body.observedAt)<120){
    await save(db,'account-metric',String(Math.floor(now/3600)),{totalAccounts:body.totalAccounts,activeUsers:body.activeUsers,observedAt:body.observedAt})
   }
  }
  await db.prepare("DELETE FROM records WHERE kind IN ('probe','account-metric') AND json_extract(data,'$.observedAt')<?").bind(now-retention).run()
 }
}
async function probeReport(db,monitors,since,latestSince=since){
 const summary=await db.prepare(`SELECT json_extract(data,'$.service') service,json_extract(data,'$.url') url,
 COUNT(CASE WHEN json_extract(data,'$.observedAt')>=? THEN 1 END) checks,
 SUM(CASE WHEN json_extract(data,'$.observedAt')>=? THEN json_extract(data,'$.ok') ELSE 0 END) successes,
 AVG(CASE WHEN json_extract(data,'$.observedAt')>=? THEN json_extract(data,'$.latencyMs') END) meanMs,
 COUNT(CASE WHEN json_extract(data,'$.observedAt')>=? AND json_extract(data,'$.planned')=0 THEN 1 END) adjustedChecks,
 COUNT(CASE WHEN json_extract(data,'$.observedAt')>=? AND json_extract(data,'$.planned')=0 AND json_extract(data,'$.ok')=1 THEN 1 END) adjustedSuccesses,
 data latest,MAX(json_extract(data,'$.observedAt')) lastTime FROM records
 WHERE kind='probe' AND json_extract(data,'$.observedAt')>=? GROUP BY service,url`).bind(since,since,since,since,since,latestSince).all()
 return monitors.map(m=>{
  const r=summary.results.find(s=>s.service===m.id&&s.url===m.url)
  if(!r)return {...m,checks:0}
  return {...m,checks:r.checks,successes:r.successes,adjustedChecks:r.adjustedChecks,adjustedSuccesses:r.adjustedSuccesses,meanMs:Math.round(r.meanMs),latest:JSON.parse(r.latest)}
 })
}
export async function publicMonitoring(db,incidents,now){
 const monitors=(await configuredMonitors(db)).filter(m=>m.showPublic===true&&m.publicId)
 const reports=monitors.length?await probeReport(db,monitors,now-retention):[]
 const services=reports.map(m=>({
  id:m.publicId,name:m.name,ok:m.latest?.ok??null,observedAt:m.latest?.observedAt??null
 }))
 const scope=r=>targetsOf(r).length?monitors.filter(m=>targetsOf(r).includes(m.id)||(r.type!=="outage"&&targetsOf(r).includes(m.service))).map(m=>m.publicId):null
 const maintenance=incidents.filter(isWindow).map(r=>({id:r.id,name:r.name,description:r.description||'',impact:r.impact||'',phase:phase(r,now),startsAt:r.startsAt,endsAt:r.endsAt,serviceIds:scope(r)}))
 return {incidents:incidents.filter(r=>(!isWindow(r)||r.status==='Scheduled')&&(r.type!=='outage'||scope(r)?.length)).map(r=>({id:r.id,name:r.name,status:r.status,...(r.type==='outage'?{impact:'outage',updates:r.updates}:{}),startsAt:r.startsAt,endsAt:r.endsAt,serviceIds:scope(r)})),services,maintenance}
}
// A check covers at most one sampling interval. Explicit reports also provide
// evidence during gaps. Group overlapping downtime before totaling seconds.
export function availability(samples,outages,since,now){
 const events=new Map()
 function span(start,end,down,planned){
  start=Math.max(start,since);end=Math.min(end,now)
  if(end<=start)return
  for(const [time,delta] of [[start,1],[end,-1]]){
   const counts=events.get(time)||[0,0,0]
   counts[0]+=delta
   if(down)counts[1]+=delta
   if(planned)counts[2]+=delta
   events.set(time,counts)
  }
 }
 for(let i=0;i<samples.length;i++){
  const p=samples[i]
  span(p.observedAt,Math.min(p.observedAt+interval,samples[i+1]?.observedAt??now),!p.ok,p.planned)
 }
 for(const r of outages)span(r.startsAt,r.endsAt??now,true,false)
 let covered=0,down=0,planned=0,last=since,knownSeconds=0,upSeconds=0,adjustedSeconds=0,adjustedUpSeconds=0
 for(const [time,delta] of [...events].sort((a,b)=>a[0]-b[0])){
  const seconds=time-last
  if(covered){
   knownSeconds+=seconds
   if(!down)upSeconds+=seconds
   if(!planned){adjustedSeconds+=seconds;if(!down)adjustedUpSeconds+=seconds}
  }
  covered+=delta[0];down+=delta[1];planned+=delta[2];last=time
 }
 return {knownSeconds,upSeconds,adjustedSeconds,adjustedUpSeconds}
}
export async function monitoringReport(db,days){
 const since=Math.floor(Date.now()/1000)-days*86400
 const monitors=await probeReport(db,await configuredMonitors(db),since)
 const now=since+days*86400
 const samples=(await db.prepare("SELECT data FROM records WHERE kind='probe' AND json_extract(data,'$.observedAt')>=? ORDER BY json_extract(data,'$.observedAt')").bind(since-interval).all()).results.map(r=>JSON.parse(r.data))
 const outages=(await db.prepare("SELECT data FROM records WHERE kind='status' AND json_extract(data,'$.type')='outage' AND coalesce(json_extract(data,'$.endsAt'),?)>?").bind(now,since).all()).results.map(r=>JSON.parse(r.data))
 for(const m of monitors)Object.assign(m,availability(samples.filter(p=>p.service===m.id&&p.url===m.url),outages.filter(r=>r.service===m.id),since,now))
 const history=(await db.prepare("SELECT data FROM records WHERE kind='account-metric' AND json_extract(data,'$.observedAt')>=? ORDER BY CAST(id AS INTEGER)").bind(since).all()).results.map(r=>JSON.parse(r.data))
 return {monitors,history,intervalSeconds:interval}
}
