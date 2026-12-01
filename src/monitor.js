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
 async function check(m){
  if(!validMonitorURL(m.url,e.MONITOR_HOSTS)||!await claim(m.id+'|'+m.url))return
  const observedAt=now+Math.floor((Date.now()-started)/1000)
  const {status,latencyMs}=await fetchCheck(m.url,{},false)
  await save(db,'probe',m.id+'|'+now,{service:m.id,url:m.url,observedAt,httpStatus:status,ok:status>=200&&status<300,latencyMs})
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
 data latest,MAX(json_extract(data,'$.observedAt')) lastTime FROM records
 WHERE kind='probe' AND json_extract(data,'$.observedAt')>=? GROUP BY service,url`).bind(since,since,since,latestSince).all()
 return monitors.map(m=>{
  const r=summary.results.find(s=>s.service===m.id&&s.url===m.url)
  if(!r)return {...m,checks:0}
  return {...m,checks:r.checks,successes:r.successes,meanMs:Math.round(r.meanMs),latest:JSON.parse(r.latest)}
 })
}
export async function publicMonitoring(db,incidents,now){
 const windowSeconds=7*86400
 const monitors=(await configuredMonitors(db)).filter(m=>m.showPublic===true&&m.publicId)
 const reports=monitors.length?await probeReport(db,monitors,now-windowSeconds,now-retention):[]
 const services=reports.map(m=>({
  id:m.publicId,name:m.name,ok:m.latest?.ok??null,observedAt:m.latest?.observedAt??null,
  latencyMs:m.latest?.latencyMs??null,uptime:m.checks?100*m.successes/m.checks:null,
  windowSeconds,checks:m.checks
 }))
 return {incidents:incidents.map(({id,name,status,startsAt,endsAt,service})=>({
  id,name,status,startsAt,endsAt,
  serviceIds:service?monitors.filter(m=>m.id===service||m.service===service).map(m=>m.publicId):null
 })),services}
}
export async function monitoringReport(db,days){
 const since=Math.floor(Date.now()/1000)-days*86400
 const monitors=await probeReport(db,await configuredMonitors(db),since)
 const history=(await db.prepare("SELECT data FROM records WHERE kind='account-metric' AND json_extract(data,'$.observedAt')>=? ORDER BY CAST(id AS INTEGER)").bind(since).all()).results.map(r=>JSON.parse(r.data))
 return {monitors,history,intervalSeconds:interval}
}
