const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const paths={overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',analytics:'M3 20h18 M6 16v-5 M12 16V5 M18 16V8',accounts:'M16 20v-2a5 5 0 0 0-10 0v2 M15 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M17 4q5 3 0 7 M18 14q4 0 4 6',roles:'m12 3 8 3v5q0 6-8 10-8-4-8-10V6z M9 12l2 2 4-5',services:'m12 3 9 5-9 5-9-5z M3 12l9 5 9-5 M3 16l9 5 9-5',applications:'m8 7-5 5 5 5 M16 7l5 5-5 5 M14 4l-4 16',security:'m12 3 8 3v5q0 6-8 10-8-4-8-10V6z M12 8v5 M12 16v.2',audit:'M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h5',flags:'M5 21V3q4-2 8 0t7 0v10q-4 2-8 0t-7 0',communications:'m3 10 17-6v15L3 14z M6 15l2 6h3l-2-5',support:'M4 13v-2a8 8 0 0 1 16 0v6q0 4-7 4 M4 12h4v6H4z M16 12h4v6h-4z',status:'M2 12h5l3-8 4 16 3-8h5',search:'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0 M15 15l6 6',bell:'M5 17h14l-2-4V9a5 5 0 0 0-10 0v4z M10 20h4',theme:'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12',calendar:'M3 6h18v15H3z M3 10h18 M8 3v5 M16 3v5',download:'M12 3v12m-5-5 5 5 5-5 M4 16v5h16v-5',cloud:'M7 18a5 5 0 0 1-1-10 6 6 0 0 1 11-1 6 6 0 0 1 0 11z',pulse:'M2 12h5l3-7 4 14 3-7h5',key:'M13 8a5 5 0 1 1 0 1L4 18v3h4v-3h3v-3',box:'m12 2 9 5v10l-9 5-9-5V7z M3 7l9 5 9-5 M12 12v10'}
const icon=k=>'<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="'+(paths[k]||paths.box)+'"/></svg>'
const labels={overview:'Overview',financial:'Financial',analytics:'Analytics',accounts:'Accounts',roles:'Roles & permissions',services:'Services',applications:'Developer console',flags:'Feature flags',security:'Security center',audit:'Audit logs',communications:'Communications',support:'Support',status:'System status'},names=Object.keys(labels),colors=['#db755e','#6886d3','#41977a','#ac82bc'],tints=['#fff0eb','#eef2ff','#e9f6ed','#f4edf9']
let page='overview',session=null,rows={},period=7,filter='',epoch=0
const records=k=>rows[k]||[]
const dialog=$('dialog')
function modal(title,html){$('#dialogBody').innerHTML='<button class="close btn" aria-label="Close dialog">×</button><h2>'+esc(title)+'</h2>'+html;$('.close').onclick=()=>dialog.close();if(!dialog.open)dialog.showModal()}
function access(){
 modal('Workspace access','<p>Signed in as '+esc(session.name)+' · '+esc(session.role)+'</p><button class="btn" id="logout">Sign out</button>')
 $('#logout').onclick=async()=>{await api('/api/logout',{});location.replace('/')}
}
async function api(url,data){const r=await fetch(url,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':session?.csrf||''},body:JSON.stringify(data)});if(r.status===401||(r.status===403&&(url==='/api/session'||!(await fetch('/api/session')).ok))){document.body.replaceChildren();location.reload();throw Error('Session ended')}const v=await r.json();if(!r.ok)throw Error(v.error||'Request failed');return v}
function nav(){let s='';for(const [section,items] of Object.entries({Workspace:['overview','analytics',...(['Owner','Super Admin'].includes(session.role)?['financial']:[])],Management:['accounts','roles','services','applications','flags'],Operations:['security','audit','communications','support','status']})){s+='<label>'+section+'</label>'+items.map(k=>'<button data-go="'+k+'" class="'+(k===page?'active':'')+'">'+icon(k)+labels[k]+'</button>').join('')}$('nav').innerHTML=s;$('#crumb').textContent=labels[page];$('#workspaceLabel').textContent='Live workspace'}
let report={monitors:[],history:[]}
async function loadReport(){
 if(session?.rights.includes('services'))report=await api('/api/monitoring?days='+period)
}
async function changePeriod(value){period=value;try{await loadReport();render()}catch(e){modal('Metrics unavailable','<p>'+esc(e.message)+'</p>')}}
async function go(k){page=names.includes(k)?k:'overview';const seq=++epoch;filter='';history.replaceState(null,'',location.pathname+location.search+'#'+page);document.body.classList.remove('open');nav();if(page==='financial'){try{if(session.rights.includes('services'))rows.services=await api('/api/records/services')}catch{}if(seq===epoch)await loadFinancial();return}if(session){if(['overview','services','analytics','status'].includes(page)){try{await loadReport()}catch{report={monitors:[],history:[]}}}if(page==='roles'&&session.manageGrants)rows.pending=await api('/api/grants/pending');const wants=['overview','analytics'].includes(page)?['accounts','services','security','audit','analytics','status']:page==='status'?['status','services']:page==='services'?['services','status']:page==='roles'&&session.manageGrants?['roles','accounts']:[page];for(const w of wants.filter(x=>session.rights.includes(x))){try{rows[w]=await api('/api/records/'+w)}catch(e){if(seq===epoch)modal('Request failed','<p>'+esc(e.message)+'</p>')}}}if(seq===epoch)render()}
const tint=(k,i)=>'<span class="tint" style="--tint:'+tints[i]+';--accent:'+colors[i]+'">'+icon(k)+'</span>'
function metrics(){const last=report.history.at(-1),current=last&&Date.now()/1000-last.observedAt<900;const checks=report.monitors.reduce((a,m)=>a+m.knownSeconds,0),ok=report.monitors.reduce((a,m)=>a+m.upSeconds,0);const values=[current?last.totalAccounts:'—',current?last.activeUsers:'—',checks?(100*ok/checks).toFixed(2)+'%':'—',session&&session.rights.includes('security')?records('security').filter(s=>s.status!=='Resolved').length:'—'];return '<div class="metrics">'+['Total accounts','Active users','Service uptime','Security alerts'].map((name,i)=>'<div class="card"><div class="metricTop">'+tint(['accounts','pulse','services','security'][i],i)+name+'</div><div class="valueRow"><strong class="value">'+values[i]+'</strong>'+'</div><div class="meta">'+[current?'Pixile Accounts':'Awaiting fresh count',current?'With a valid session':'Awaiting fresh count','Known service time · '+period+' days','Open incidents'][i]+'</div></div>').join('')+'</div>'}
function chart(){return '<section class="panel"><div class="panelhead"><div><h2>Ecosystem activity</h2><p>Account activity across Pixile services</p></div><select id="period" aria-label="Activity period"><option value="7">7 days</option><option value="30" '+(period===30?'selected':'')+'>30 days</option></select></div><div class="chart"><div class="legend"><span><i class="dot" style="background:#df7a61"></i>Total users</span><span><i class="dot" style="background:#738edb"></i>Active users</span></div>'+accountPlot()+'</div></section>'}
function health(id){const samples=records('analytics').filter(v=>v.service===id).sort((a,b)=>b.observedAt-a.observedAt);const last=samples[0];return !last?'Unmonitored':Date.now()/1000-last.observedAt>120?'Stale':last.errors?'Degraded':'Reporting'}
function monitorForm(m){
 if(!session)return location.reload()
 if(!session.rights.includes('services'))return access()
 const builtin=m?.id==='pixile-accounts'
 const owner=session.role==='Owner'
 const readonly=builtin?' readonly':''
 const publicSetting=owner?'<label><span><input type="checkbox" id="monitorPublic" '+(m?.showPublic===true?'checked':'')+'> Show on public status page</span><small>The display name and check results will be public.</small></label>':''
 modal(m?'Edit monitor':'Add monitor','<form class="form" id="monitorForm"><label>Service name<input id="monitorName" maxlength="200" required'+readonly+' value="'+esc(m?.name||'')+'"></label><label>Health URL<input type="url" id="monitorURL" required'+readonly+' placeholder="https://service.pixile.co/health" value="'+esc(m?.url||'')+'"></label><label>Linked Control service ID <small>Optional. Applies service-scoped maintenance to this monitor.</small><input id="monitorService" value="'+esc(m?.service||'')+'"></label>'+publicSetting+'<p>Use an HTTPS endpoint that returns a successful status when the service is available.</p><button class="btn primary">Save monitor</button>'+(m&&!builtin?' <button type="button" class="btn" id="stopMonitor">Stop monitoring</button>':'')+'<p role="status" id="monitorMessage"></p></form>')
 const save=async status=>{
  try{
   await api('/api/records/monitors',{id:m?.id||crypto.randomUUID(),data:{name:$('#monitorName').value.trim(),url:new URL($('#monitorURL').value).href,status,service:$('#monitorService').value.trim(),...(owner?{showPublic:status==='Active'&&$('#monitorPublic').checked}:{})},reason:status==='Disabled'?'Stopped service monitoring':m?'Updated service monitor':'Added service monitor'})
   dialog.close();await go(page)
   if(status==='Active'){await api('/api/v1/monitor-tick',{});await loadReport();render()}
  }catch(err){if(dialog.open)$('#monitorMessage').textContent=err.message;else modal('Monitor check failed','<p>'+esc(err.message)+'</p>')}
 }
 $('#monitorForm').onsubmit=e=>{e.preventDefault();save('Active')}
 if($('#stopMonitor'))$('#stopMonitor').onclick=()=>save('Disabled')
}
function outageTracker(){
 if(!session.rights.includes('status'))return ''
 const outages=records('status').filter(r=>r.type==='outage').sort((a,b)=>b.updates.at(-1).at-a.updates.at(-1).at)
 return '<section class="panel activity"><div class="panelhead"><h2>Outage tracker</h2><button class="btn" data-outage="">Report outage</button></div>'+outages.map(r=>'<details><summary>'+esc(r.name)+' · '+esc(report.monitors.find(m=>m.id===r.service)?.name||r.service)+' · '+esc(r.status)+'</summary>'+r.updates.slice().reverse().map(u=>'<p>'+esc(new Date(u.at*1000).toLocaleString())+' · '+esc(u.status)+'<br>'+esc(u.message)+'</p>').join('')+(r.status==='Resolved'?'':'<button class="btn" data-outage="'+esc(r.id)+'">Post update</button>')+'</details>').join('')+(outages.length?'':'<p class="empty">No outages reported.</p>')+'</section>'
}
function outageForm(id){
 const old=records('status').find(r=>r.id===id)
 const fields=old?'<label>Stage<select name="status">'+['Investigating','Identified','Monitoring','Resolved'].map(s=>'<option '+(s===old.status?'selected':'')+'>'+s+'</option>').join('')+'</select></label>':field('name','Outage title','','required maxlength="200"')+'<label>Affected monitor<select name="service" required>'+report.monitors.map(m=>'<option value="'+esc(m.id)+'">'+esc(m.name)+'</option>').join('')+'</select></label><label><input type="checkbox" name="publish"> Publish updates on the status page for a public monitor</label>'
 modal(old?'Update outage':'Report outage','<form class="form" id="outageForm">'+fields+'<label>Update<textarea name="message" required maxlength="1000"></textarea></label><button class="btn primary">Save report</button><p role="status"></p></form>')
 const form=$('#outageForm'),target=id||crypto.randomUUID()
 form.onsubmit=async event=>{
  event.preventDefault()
  const f=new FormData(form)
  event.submitter.disabled=true
  try{await api('/api/records/status',{id:target,outageAction:old?'update':'report',revision:old?.revision,data:{...Object.fromEntries(f),public:f.has('publish'),status:f.get('status')||'Investigating'},reason:old?'Posted outage update':'Reported service outage'})
   dialog.close();await go(page)
  }catch(err){form.querySelector('[role=status]').textContent=err.message}finally{event.submitter.disabled=false}
 }
}
function liveHealth(){
 const items=report.monitors.map((m,i)=>{
  const v=m.latest,stale=v&&Date.now()/1000-v.observedAt>900
  const outage=records('status').some(r=>r.type==='outage'&&r.service===m.id&&r.status!=='Resolved')
  const status=outage?'Reported outage':!v?'Awaiting check':stale?'Stale':v.ok?'Operational':v.planned?'Planned downtime':'Down'
  const check=v?(v.httpStatus?'HTTP '+v.httpStatus:'Connection failed')+' · '+v.latencyMs+' ms · '+new Date(v.observedAt*1000).toLocaleString():'No observations yet'
  const percent=(up,total)=>total?(100*up/total).toFixed(2)+'%':'—'
  const stats=' · Uptime '+percent(m.upSeconds,m.knownSeconds)+' · Maintenance-adjusted '+percent(m.adjustedUpSeconds,m.adjustedSeconds)+' · Raw checks '+percent(m.successes,m.checks)+' ('+m.checks+')'
  return '<div class="serviceRow">'+tint('pulse',i%4)+'<div><strong>'+esc(m.name)+'</strong><small>'+esc(m.url)+'</small><small>'+esc(check+stats)+'</small>'+(m.showPublic===true?'<small>Shown on public status page</small>':'')+((m.id!=='pixile-accounts'||session.role==='Owner')?'<button class="link" data-monitor="'+esc(m.id)+'">Edit monitor</button>':'')+'</div><span class="badge '+(status==='Operational'?'':'amber')+'">'+status+'</span></div>'
 }).join('')
 return '<section class="panel monitorPanel"><div class="panelhead"><div><h2>Service health</h2><p>HTTPS availability checks</p></div><button class="btn" data-add-monitor>+ Add monitor</button></div><div class="services">'+items+'</div></section>'+outageTracker()
}
function accountPlot(){
 const points=report.history
 if(!points.length)return '<p class="empty">Awaiting account measurements.</p>'
 const first=points[0].observedAt,end=points.at(-1).observedAt,maximum=Math.max(1,...points.map(x=>x.totalAccounts))
 const x=t=>30+450*(t-first)/Math.max(1,end-first),y=n=>145-125*n/maximum
 const lines=['totalAccounts','activeUsers'].map((k,i)=>'<polyline fill="none" stroke="'+colors[i]+'" stroke-width="2" points="'+points.map(p=>x(p.observedAt)+','+y(p[k])).join(' ')+'"/>'+points.map(p=>'<circle r="3" fill="'+colors[i]+'" cx="'+x(p.observedAt)+'" cy="'+y(p[k])+'"><title>'+new Date(p.observedAt*1000).toLocaleString()+' · '+p[k]+' '+(i?'active':'total')+'</title></circle>').join('')).join('')
 return '<svg viewBox="0 0 510 175" role="img" aria-label="Measured Pixile account history"><text x="1" y="20">'+maximum+'</text><text x="1" y="145">0</text>'+lines+'</svg><small>Latest measurement · '+new Date(end*1000).toLocaleString()+'</small>'
}
function table(k,items,compact=false){if(k==='status')items=items.filter(r=>!maintenanceRecord(r)&&r.type!=='outage');if(!items.length)return '<p class="empty">'+('No matching records.')+'</p>';let audit=k==='audit';return '<div class="tablewrap"><table><thead><tr>'+(audit?['Administrator','Action','Resource','Time']:['Name','Identifier','Role / status','']).map(v=>'<th>'+v+'</th>').join('')+'</tr></thead><tbody>'+items.map((r,i)=>'<tr>'+(audit?'<td><span class="ident" style="background:'+tints[i%4]+';color:'+colors[i%4]+'">'+esc((r.actorName||r.actor||'').split(' ').map(w=>w[0]).slice(0,2).join(''))+'</span>'+esc(r.actorName||r.actor)+'</td><td>'+esc(r.name||r.reason)+'</td><td><span class="tag">'+esc(r.kind)+'</span></td><td>'+esc(r.time||new Date(r.stamp*1000).toLocaleString())+'</td>':'<td>'+esc(r.name)+'</td><td class="note">'+esc(r.id)+'</td><td>'+esc([r.role,r.status].filter(Boolean).join(' · '))+'</td><td><button class="btn" data-edit="'+esc(r.id)+'">Details</button></td>')+'</tr>').join('')+'</tbody></table></div>'}
const desc={accounts:'Manage identities, roles, sessions, and service access.',roles:'Review administrative roles and granular permissions.',services:'Manage connected services, callbacks, and credentials.',applications:'Manage applications and integration credentials.',security:'Review security incidents and access concerns.',audit:'Inspect administrative changes and their recorded reasons.',flags:'Manage targeted access and gradual feature rollouts.',communications:'Manage announcements and service notices.',support:'Track support tickets and ecosystem reports.',status:'Manage incidents and maintenance records.',analytics:'Explore user activity across the Pixile ecosystem.'}
function telemetry(){const samples=records('analytics').filter(s=>s.observedAt>Date.now()/1000-period*86400);return '<section class="panel activity"><div class="panelhead"><h2>Service telemetry</h2></div>'+(samples.length?'<div class="tablewrap"><table><tr><th>Service</th><th>Requests</th><th>Errors</th><th>Response time</th><th>Observed</th></tr>'+samples.sort((a,b)=>b.observedAt-a.observedAt).slice(0,100).map(s=>'<tr><td>'+esc(s.service)+'</td><td>'+esc(s.requests)+'</td><td>'+esc(s.errors)+'</td><td>'+esc(s.latencyMs)+' ms</td><td>'+esc(new Date(s.observedAt*1000).toLocaleString())+'</td></tr>').join('')+'</table></div>':'<p class="empty">No service measurements for this period.</p>')+'</section>'}
const maintenanceRecord=r=>r.type==='maintenance'||r.status==='Scheduled'
const windowPhase=r=>r.status==='Canceled'?'Canceled':r.status==='Completed'||r.endsAt<=Date.now()/1000?'Completed':r.startsAt>Date.now()/1000?'Upcoming':'Ongoing'
function schedulePanel(){
 const events=records('status').filter(maintenanceRecord)
 return '<section class="panel activity"><div class="panelhead"><div><h2>Scheduled maintenance</h2><p>Times shown in '+esc(Intl.DateTimeFormat().resolvedOptions().timeZone)+'</p></div><button class="btn primary" data-window="">Schedule maintenance</button></div>'+['Ongoing','Upcoming','Completed','Canceled'].map(phase=>{
 const list=events.filter(r=>windowPhase(r)===phase).sort((a,b)=>phase==='Upcoming'?a.startsAt-b.startsAt:b.startsAt-a.startsAt)
 return '<details '+(['Ongoing','Upcoming'].includes(phase)?'open':'')+'><summary>'+phase+' ('+list.length+')</summary>'+list.map(r=>'<div class="windowRow"><div><strong>'+esc(r.name)+'</strong><p>'+esc(new Date(r.startsAt*1000).toLocaleString())+' – '+esc(new Date(r.endsAt*1000).toLocaleString())+' · '+(r.public?'Published':'Private')+'</p></div><button class="btn" data-window="'+esc(r.id)+'">Details</button></div>').join('')+'</details>'
 }).join('')+'</section>'
}
function windowForm(id){
 if(!session)return location.reload()
 if(!session.rights.includes('status'))return access()
 const r=records('status').find(x=>x.id===id),phase=r&&windowPhase(r),closed=['Completed','Canceled'].includes(phase),now=Math.ceil(Date.now()/3600000)*3600
 const targets=r?.targets??(r?.service?[r.service]:[])
 const choices=new Map([...records('services').map(x=>[x.id,x.name]),...report.monitors.map(x=>[x.service||x.id,x.name])])
 for(const key of targets)if(!choices.has(key))choices.set(key,key)
 const local=t=>{const d=new Date(t*1000);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,19)}
 modal(r?'Maintenance details':'Schedule maintenance','<form class="form" id="windowForm"><fieldset '+(closed?'disabled':'')+'><label>Title<input id="winName" required maxlength="200" value="'+esc(r?.name||'')+'"></label><label>Description<textarea id="winDesc" maxlength="2000">'+esc(r?.description||'')+'</textarea></label><label>Expected impact<input id="winImpact" required maxlength="500" value="'+esc(r?.impact||'')+'"></label><label>Affected services<select id="winTargets" multiple>'+[...choices].map(([key,name])=>'<option value="'+esc(key)+'" '+(targets.includes(key)?'selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label><p>Leave the selection empty for ecosystem-wide maintenance.</p><label>Start<input id="winStart" type="datetime-local" step="1" required '+(phase==='Ongoing'?'readonly':'')+' value="'+local(r?.startsAt??now)+'"></label><label>Expected completion<input id="winEnd" type="datetime-local" step="1" required value="'+local(r?.endsAt??now+3600)+'"></label><p>Timezone: '+esc(Intl.DateTimeFormat().resolvedOptions().timeZone)+'</p><label><input type="checkbox" id="winPublic" '+(r?.public?'checked':'')+'> Publish to status.pixile.co</label></fieldset>'+(closed?'':'<button class="btn primary">Save schedule</button>')+(phase==='Upcoming'?' <button type="button" class="btn" data-action="start">Start now</button> <button type="button" class="btn" data-action="cancel">Cancel event</button>':'')+(phase==='Ongoing'?' <button type="button" class="btn" data-action="extend">Extend to entered end</button> <button type="button" class="btn" data-action="complete">Complete now</button>':'')+'<p id="windowFeedback" role="status"></p></form>')
 async function submit(action){
 const data={name:$('#winName').value,description:$('#winDesc').value,impact:$('#winImpact').value,startsAt:phase==='Ongoing'?r.startsAt:new Date($('#winStart').value).getTime()/1000,endsAt:new Date($('#winEnd').value).getTime()/1000,targets:Array.from($('#winTargets').selectedOptions,x=>x.value),public:$('#winPublic').checked}
 try{await api('/api/records/status',{id:id||crypto.randomUUID(),revision:r?.revision||0,data,maintenanceAction:action,reason:'Maintenance '+action});dialog.close();await go('status')}catch(e){$('#windowFeedback').textContent=e.message}
 }
 $('#windowForm').onsubmit=e=>{e.preventDefault();submit('save')}
 $('#windowForm').querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>submit(b.dataset.action))
}
function grantPanel(){
 const target=rows.pending
 const body=target?'<p>Verified account: <strong>'+esc(target.username)+'</strong> · '+esc(target.sub)+'</p><label>Permission level<select name="role">'+records('roles').filter(r=>r.id!=='Owner').map(r=>'<option '+(r.id==='User'?'selected':'')+' value="'+esc(r.id)+'">'+esc(r.name)+'</option>').join('')+'</select></label><small>User removes Control access.</small><button class="btn primary">Save permissions</button>':'<label>Pixile username<input name="username" required maxlength="24" autocomplete="off"></label><button class="btn primary">Verify account and confirm my password</button>'
 const admins=records('accounts').filter(r=>r.role!=='User')
 const html='<section class="panel activity"><h2>Assign access</h2><form id="grantForm" class="form">'+body+'<p role="status"></p></form><h2>Activity log screen names</h2><form id="aliasForm" class="form"><label>Administrator<select name="id">'+admins.map(r=>'<option value="'+esc(r.id)+'">'+esc(r.name)+' · '+esc(r.id)+'</option>').join('')+'</select></label><label>Screen name<input name="name" maxlength="80" required></label><button class="btn">Save screen name</button><p role="status"></p></form></section>'
 $('main').querySelector('.title').insertAdjacentHTML('afterend',html)
 for(const form of [$('#grantForm'),$('#aliasForm')])form.onsubmit=async event=>{
  event.preventDefault();event.submitter.disabled=true
  const data=Object.fromEntries(new FormData(form)),message=form.querySelector('[role=status]')
  try{
   if(form.id==='aliasForm'){await api('/api/grants/rename',data);message.textContent='Screen name saved.'}
   else if(target){await api('/api/grants/assign',{...data,sub:target.sub});await go('roles');$('#grantForm [role=status]').textContent='Permissions saved for '+target.username}
   else{const proof=await api('/api/grants/lookup',data);location.assign(proof.url)}
  }catch(err){message.textContent=err.message}finally{event.submitter.disabled=false}
 }
}
function render(){let overview=page==='overview',anal=page==='analytics';$('main').innerHTML='<div class="eyebrow">CONTROL PLANE</div><div class="title"><div><h1>'+(overview?'Ecosystem overview':labels[page])+'</h1><p>'+(overview?'A unified view of your Pixile ecosystem.':desc[page])+'</p></div><div class="tools">'+(overview||anal?'<button class="btn" id="range">'+icon('calendar')+'Last '+period+' days</button><button class="btn primary" id="export">'+icon('download')+'Export report</button>':page!=='audit'?'<button class="btn primary" id="new">+ New record</button>':'')+'</div></div>'+(overview||anal?metrics()+'<div class="grid">'+chart()+liveHealth()+'</div><section class="panel activity"><div class="panelhead"><div><h2>Recent activity</h2><p>Latest administrative actions across your workspace</p></div><button class="btn" data-go="audit">View audit log</button></div>'+table('audit',records('audit').slice(0,4),true)+'</section>':'<section class="panel activity"><div class="panelhead"><h2>'+labels[page]+'</h2><input id="filter" style="width:min(55%,240px)" placeholder="Filter records…" aria-label="Filter records"></div><div id="list">'+table(page,records(page))+'</div></section>');if(page==='roles'&&session.manageGrants)grantPanel();if(page==='status')$('main').querySelector('.title').insertAdjacentHTML('afterend',schedulePanel());if(page==='services')$('main').insertAdjacentHTML('beforeend',liveHealth());if(anal)$('main').insertAdjacentHTML('beforeend',telemetry());if($('#range'))$('#range').onclick=()=>{modal('Reporting period',[7,30].map(n=>'<button class="result" data-period="'+n+'">Last '+n+' days</button>').join(''))};if($('#period'))$('#period').onchange=e=>{changePeriod(+e.target.value)};if($('#export'))$('#export').onclick=()=>{let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({workspace:'live',periodDays:period,services:records('services'),activity:records('audit')},null,2)],{type:'application/json'}));a.download='pixile-'+('live')+'-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};if($('#filter'))$('#filter').oninput=e=>{$('#list').innerHTML=table(page,records(page).filter(r=>JSON.stringify(r).toLowerCase().includes(e.target.value.toLowerCase())))};if($('#new'))$('#new').onclick=()=>edit()}
const templates={accounts:{name:'',role:'User',status:'Active',restrictions:[],beta:false},roles:{name:'',permissions:[]},services:{name:'',status:'Active',callback:''},applications:{name:'',status:'Active',callback:''},flags:{name:'',status:'Active',rollout:0,targets:[],betaOnly:false},communications:{name:'',body:'',service:'',status:'Draft'}}
function edit(id){const r=records(page).find(v=>v.id===id),d={...(r||templates[page]||{name:'',status:'Open'})};delete d.id;delete d.revokedAt;const writable=session?.rights.includes(page);modal(r?'Record details':'New '+labels[page].toLowerCase()+' record','<form class="form"><label>Identifier<input required id="rid" '+(r?'readonly':'')+' value="'+esc(id||'')+'"></label><label>Configuration<textarea required id="data">'+esc(JSON.stringify(d,null,2))+'</textarea></label>'+(writable?'<label>Reason for change<input required id="reason"></label>'+(['services','applications'].includes(page)?'<label><input style="width:auto;display:inline" type="checkbox" id="rotate"> Rotate credential</label>':'')+(page==='accounts'?'<label><input style="width:auto;display:inline" type="checkbox" id="revoke"> Revoke sessions</label>':'')+'<button class="btn primary">Save change</button>':'<p>Verified administrative access is required to save changes.</p>')+'<p id="feedback" role="status"></p></form>');$('.form').onsubmit=async e=>{e.preventDefault();if(!writable)return;try{let v=await api('/api/records/'+page,{id:$('#rid').value,data:JSON.parse($('#data').value),reason:$('#reason').value,rotate:$('#rotate')?.checked,revoke:$('#revoke')?.checked});dialog.close();await go(page);if(v.credential)modal('Copy the new credential','<p>This value is displayed once.</p><textarea readonly>'+esc(v.credential)+'</textarea>')}catch(err){$('#feedback').textContent=err.message}}}
function search(){modal('Search workspace','<input id="query" placeholder="Search pages and records…" autofocus><div id="results"></div>');const update=()=>{const term=$('#query').value.toLowerCase();$('#results').innerHTML=names.filter(k=>labels[k].toLowerCase().includes(term)).map(k=>'<button class="result" data-go="'+k+'">'+labels[k]+'</button>').join('')+(term?names.flatMap(k=>records(k).filter(r=>(r.name||'').toLowerCase().includes(term)).map(r=>'<button class="result" data-go="'+k+'">'+esc(r.name)+' · '+labels[k]+'</button>')).slice(0,20).join(''):'');if(!$('#results').innerHTML)$('#results').textContent='No matches'};$('#query').oninput=update;update()}
document.onclick=e=>{let t=e.target.closest('button');if(t?.hasAttribute('data-outage'))outageForm(t.dataset.outage);if(t?.hasAttribute('data-window'))windowForm(t.dataset.window);if(t?.hasAttribute('data-add-monitor'))monitorForm();if(t?.dataset.monitor)monitorForm(report.monitors.find(m=>m.id===t.dataset.monitor));if(t?.dataset.go){dialog.close();go(t.dataset.go)}if(t?.dataset.edit)edit(t.dataset.edit);if(t?.dataset.period){dialog.close();changePeriod(+t.dataset.period)}if(document.body.classList.contains('open')&&!e.target.closest('aside,#menu'))document.body.classList.remove('open')}
$('#menu').onclick=()=>document.body.classList.toggle('open');$('#search').innerHTML=icon('search')+'<span>Search workspace…</span><kbd>⌘ K</kbd>';$('#search').onclick=search;$('#bell').innerHTML=icon('bell');$('#bell').onclick=()=>modal('Notifications',records('security').map(r=>'<button class="result" data-go="security">'+esc(r.name)+'</button>').join('')||'<p>No available notifications.</p>');$('#workspace').onclick=$('#profile').onclick=access;document.onkeydown=e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();search()}};function theme(){let dark=localStorage.pixileTheme==='dark';document.body.classList.toggle('dark',dark);$('#theme').innerHTML=icon('theme')+(dark?'Light mode':'Dark mode')}$('#theme').onclick=()=>{localStorage.pixileTheme=document.body.classList.contains('dark')?'light':'dark';theme()};theme();
let financeYear=new Date().getUTCFullYear(),financeData=null
const usd=c=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100)
const cents=v=>{if(!/^\d+(\.\d{1,2})?$/.test(v))throw Error('Enter a USD amount with up to two decimal places');return Math.round(Number(v)*100)}
async function loadFinancial(){
 const year=financeYear
 $('main').innerHTML='<p class="empty">Loading financial records…</p>'
 try{
  const data=await api('/api/financial?year='+year)
  if(page!=='financial'||year!==financeYear)return
  financeData=data;financialPage()
 }catch(e){if(page==='financial')$('main').innerHTML='<p class="empty">'+esc(e.message)+'</p>'}
}
function financialPage(){
 const {expenses,report:r,budget}=financeData
 const cards=[[r.year+' actual spending',r.actual],[r.current+' projected total',r.currentProjection],[(r.current+1)+' projected total',r.nextProjection],['Monthly recurring',r.monthlyRecurring],['Annual recurring',r.annualRecurring]]
 function panel(name,body){return '<section class="panel activity"><div class="panelhead"><h2>'+esc(name)+'</h2></div>'+body+'</section>'}
 function grid(head,rows){return rows.length?'<div class="tablewrap"><table><thead><tr>'+head.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<p class="empty">No entries.</p>'}
 function split(title,items){return panel(title+' · '+r.year,grid([title,'Actual spending'],items.sort((a,b)=>b[1]-a[1]).map(([k,v])=>[esc(k),usd(v)])))}
 const pay=(e,d='')=>'<button class="btn" data-fin-pay="'+esc(e.id)+'" data-due="'+esc(d)+'">Record payment</button>'
 $('main').innerHTML='<div class="title"><div><h1>Financial</h1><p>Expenses and forecasts in USD.</p></div><div class="tools"><label>Calendar year <input type="number" min="1900" max="2199" id="finYear" value="'+r.year+'"></label><button class="btn primary" id="finNew">Add expense</button></div></div><div class="metrics">'+cards.map(([title,n])=>'<div class="card"><div class="metricTop">'+esc(title)+'</div><div class="valueRow"><strong class="value">'+usd(n)+'</strong></div></div>').join('')+'</div><p>Forecasts include recorded payments and unpaid charges scheduled from today, including plans. Recurring costs show the normalized cost of current commitments.</p>'+
 panel('Development budget · '+r.year,'<div class="windowRow fin-pad"><span>'+(budget?.cents!=null?usd(budget.cents)+' budget · '+usd(budget.cents-r.actual)+' remaining after actual spending':'No budget set.')+'</span><button class="btn" id="finBudget">Edit budget</button></div>')+
 panel('Expenses',grid(['Name','Category','Pixile service','Amount','Schedule','First charge',''],expenses.map(e=>[esc(e.name),esc(e.category),esc(e.service||'Unassigned'),usd(e.cents)+(e.renewalCents!=null?' first, then '+usd(e.renewalCents):''),esc(e.frequency)+(e.planned?' · Planned':''),esc(e.startDate),'<button class="btn" data-fin-edit="'+esc(e.id)+'">Edit</button> '+pay(e)])))+
 '<div class="grid">'+split('Category',r.byCategory)+split('Pixile service',r.byService)+'</div>'+
 panel('Upcoming payments',grid(['Due','Expense','Amount','Type'],r.upcoming.map(p=>[p.date,esc(p.name),usd(p.cents),p.planned?'Planned':'Scheduled'])))+
 panel('Upcoming renewals',grid(['Renewal date','Expense'],r.renewals.map(p=>[p.date,esc(p.name)])))+
 panel('Recorded payments · '+r.year,grid(['Paid on','Expense','Scheduled occurrence','Actual amount',''],expenses.flatMap(e=>e.payments.filter(p=>Number(p.paid.slice(0,4))===r.year).map(p=>[p.paid,esc(e.name),p.due,usd(p.cents),'<button class="btn" data-fin-pay="'+esc(e.id)+'" data-due="'+p.due+'">Correct payment</button>'])).sort((a,b)=>b[0].localeCompare(a[0]))))
 $('#finYear').onchange=e=>{if(e.target.checkValidity()&&e.target.value){financeYear=+e.target.value;loadFinancial()}}
 $('#finNew').onclick=()=>expenseForm()
 $('#finBudget').onclick=()=>budgetForm()
 $('main').querySelectorAll('[data-fin-edit]').forEach(b=>b.onclick=()=>expenseForm(expenses.find(e=>e.id===b.dataset.finEdit)))
 $('main').querySelectorAll('[data-fin-pay]').forEach(b=>b.onclick=()=>paymentForm(expenses.find(e=>e.id===b.dataset.finPay),b.dataset.due))
}
function financeForm(title,fields,submit,button='Save'){
 modal(title,'<form class="form" id="finForm">'+fields+'<button class="btn primary">'+button+'</button><p role="status" id="finError"></p></form>')
 $('#finForm').onsubmit=async event=>{
  event.preventDefault();const button=event.submitter;button.disabled=true
  try{await api('/api/financial?year='+financeYear,submit(new FormData(event.target)));dialog.close();await loadFinancial()}
  catch(e){$('#finError').textContent=e.message}finally{button.disabled=false}
 }
}
function field(name,title,value='',attrs=''){return '<label>'+title+'<input name="'+name+'" value="'+esc(value)+'" '+attrs+'></label>'}
function expenseForm(e){
 const id=e?.id||crypto.randomUUID()
 const services=records('services').map(r=>'<option value="'+esc(r.name)+'"></option>').join('')
 const freq=['once','weekly','biweekly','monthly','quarterly','annual']
 financeForm(e?'Edit expense':'Add expense',
 field('name','Expense name',e?.name,'required maxlength="200"')+
 field('amount','First payment (USD)',e?(e.cents/100).toFixed(2):'','required type="number" min=".01" step=".01"')+
 field('category','Category',e?.category,'required maxlength="100"')+
 field('service','Associated Pixile service',e?.service,'list="finServices" maxlength="160"')+'<datalist id="finServices">'+services+'</datalist>'+
 field('startDate','First scheduled payment',e?.startDate||financeData.today,'type="date" required')+
 '<label>Billing frequency<select name="frequency">'+freq.map(v=>'<option '+(v===e?.frequency?'selected':'')+' value="'+v+'">'+(v==='once'?'One-time':v[0].toUpperCase()+v.slice(1))+'</option>').join('')+'</select></label>'+
 field('renewalAmount','Renewal price (USD, optional)',e?.renewalCents!=null?(e.renewalCents/100).toFixed(2):'','type="number" min=".01" step=".01" placeholder="Same as first payment"')+
 field('renewalDate','Renewal reminder',e?.renewalDate,'type="date"')+field('cancelDate','Cancellation effective on',e?.cancelDate,'type="date"')+
 '<label>Notes<textarea name="notes" maxlength="2000">'+esc(e?.notes||'')+'</textarea></label>'+
 '<label><input class="finCheck" type="checkbox" name="planned" '+(e?.planned?'checked':'')+'> Planned expense</label>'+
 (!e?'<label><input type="checkbox" class="finCheck" name="paidFirst"> First payment has been paid on the scheduled date</label>':''),
 f=>({...Object.fromEntries(f),action:'save',id,revision:e?.revision||0,cents:cents(f.get('amount')),renewalCents:f.get('renewalAmount')?cents(f.get('renewalAmount')):null,planned:f.has('planned'),paidFirst:f.has('paidFirst')}))
 const {frequency,renewalAmount}=$('#finForm').elements
 function toggleRenewal(){
  renewalAmount.disabled=frequency.value==='once'
  renewalAmount.parentElement.style.display=renewalAmount.disabled?'none':''
 }
 frequency.onchange=toggleRenewal
 toggleRenewal()
 if(e){const b=document.createElement('button');b.className='btn';b.textContent='Delete expense';$('#dialogBody').append(b);b.onclick=()=>financeForm('Delete expense?','<p>Delete '+esc(e.name)+' and its '+e.payments.length+' recorded payments?</p>',()=>({action:'delete',id:e.id,revision:e.revision}),'Delete expense')}
}
function paymentForm(e,due){
 const amountFor=date=>e.payments.find(payment=>payment.due===date)?.cents??(date===e.startDate?e.cents:(e.renewalCents??e.cents))
 const p=e.payments.find(p=>p.due===due)
 financeForm(p?'Correct payment':'Record payment',
 field('due','Scheduled occurrence',due||e.startDate,'type="date" required '+(p?'readonly':''))+
 field('paid','Actual payment date',p?.paid||financeData.today,'type="date" required max="'+financeData.today+'"')+
 field('amount','Paid amount (USD)',(amountFor(due||e.startDate)/100).toFixed(2),'type="number" min=".01" step=".01" required'),
 f=>({action:'payment',id:e.id,revision:e.revision,due:f.get('due'),paid:f.get('paid'),cents:cents(f.get('amount'))}))
 const fields=$('#finForm').elements
 fields.due.onchange=()=>{fields.amount.value=(amountFor(fields.due.value)/100).toFixed(2)}
}
function budgetForm(){
 const b=financeData.budget
 financeForm('Development budget · '+financeYear,field('amount','Annual budget (USD)',b?.cents!=null?(b.cents/100).toFixed(2):'','type="number" min="0" step=".01"')+'<p>Leave blank to clear this budget.</p>',f=>({action:'budget',revision:b?.revision||0,cents:f.get('amount')?cents(f.get('amount')):null}))
}
window.addEventListener('pagehide',()=>{document.body.hidden=true})
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
session=await api('/api/session')
await go(location.hash.slice(1))
setInterval(async()=>{if(session&&!document.hidden&&!dialog.open&&['overview','services','analytics','status'].includes(page)){try{await loadReport();if(session.rights.includes("status"))rows.status=await api("/api/records/status");if(!dialog.open)render()}catch{}}},60000)

document.addEventListener('visibilitychange',()=>{if(!document.hidden)api('/api/session').catch(()=>{})})
setInterval(()=>{if(!document.hidden)api('/api/session').catch(()=>{})},60000)
