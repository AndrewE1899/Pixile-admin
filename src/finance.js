const annualFactors={once:0,weekly:52,biweekly:26,monthly:12,quarterly:4,annual:1}
const monthSteps={monthly:1,quarterly:3,annual:12}
const dayMs=86400000
const invalid=message=>{throw Object.assign(new Error(message),{status:400})}
const iso=d=>d.toISOString().slice(0,10)
function date(value){
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\d$/.test(value)||value<'1900-01-01'||value>'2199-12-31'||!Number.isFinite(Date.parse(value))||iso(new Date(value))!==value)invalid('Enter a valid calendar date')
 return value
}
function money(value,zero=false){
 if(!Number.isSafeInteger(value)||value<(zero?0:1)||value>99999999999)invalid('Enter a valid USD amount')
 return value
}
function label(value,max,required=false){
 if(typeof value!=='string'||value.length>max||(required&&!value.trim()))invalid('Check the expense fields')
 return value.trim()
}
export function* dueDates(e,from,to){
 const first=new Date(e.startDate),start=+first,lo=new Date(from),limit=e.cancelDate&&e.cancelDate<to?e.cancelDate:to
 const step=monthSteps[e.frequency],days=e.frequency==='weekly'?7:14
 let n=step?Math.floor(((lo.getUTCFullYear()-first.getUTCFullYear())*12+lo.getUTCMonth()-first.getUTCMonth())/step):Math.floor((+lo-start)/(days*dayMs))
 for(n=e.frequency==='once'?0:Math.max(0,n);;n++){
  let due=e.startDate
  if(step){
   const y=first.getUTCFullYear(),m=first.getUTCMonth()+n*step,last=new Date(Date.UTC(y,m+1,0)).getUTCDate()
   due=iso(new Date(Date.UTC(y,m,Math.min(first.getUTCDate(),last))))
  }else if(e.frequency!=='once')due=iso(new Date(start+n*days*dayMs))
  if(due>limit||due===e.cancelDate)return
  if(due>=from)yield due
  if(e.frequency==='once')return
 }
}
export function updateExpense(old,input,today){
 const {action}=input
 if(action==='delete'){if(!old)invalid('Expense no longer exists');return null}
 if(action==='payment'){
  if(!old)invalid('Unknown expense')
  const due=date(input.due),paid=date(input.paid)
  if(paid>today)invalid('Actual payments cannot be in the future')
  const existing=old.payments.find(p=>p.due===due)
  if(!existing&&![...dueDates(old,due,due)].length)invalid('Choose a scheduled occurrence')
  const payment={due,paid,cents:money(input.cents),category:existing?.category??old.category,service:existing?.service??old.service}
  return {...old,payments:[...old.payments.filter(p=>p.due!==due),payment],revision:old.revision+1}
 }
 if(action!=='save')invalid('Unknown expense action')
 const e={name:label(input.name,200,true),category:label(input.category,100,true),service:label(input.service,160),notes:label(input.notes,2000),cents:money(input.cents),startDate:date(input.startDate),frequency:input.frequency,planned:input.planned,renewalDate:input.renewalDate?date(input.renewalDate):'',cancelDate:input.cancelDate?date(input.cancelDate):'',payments:old?.payments??[],revision:(old?.revision??0)+1}
 if(!Object.hasOwn(annualFactors,e.frequency)||typeof e.planned!=='boolean'||(e.cancelDate&&e.cancelDate<e.startDate))invalid('Check the schedule and cancellation date')
 const renewal=Object.hasOwn(input,'renewalCents')?input.renewalCents:old?.renewalCents
 if(e.frequency!=='once'&&renewal!=null)e.renewalCents=money(renewal)
 if(!old&&input.paidFirst){
  if(e.startDate>today||e.planned)invalid('A future or planned charge cannot be recorded as paid')
  e.payments=[{due:e.startDate,paid:e.startDate,cents:e.cents,category:e.category,service:e.service}]
 }
 return e
}
export function financeReport(expenses,year,today){
 const current=Number(today.slice(0,4)),actual=new Map(),projected=new Map(),byCategory=new Map(),byService=new Map(),upcoming=[],renewals=[]
 let annualRecurring=0
 const add=(map,k,v)=>map.set(k,(map.get(k)||0)+v)
 for(const e of expenses){
  const paid=new Set(e.payments.map(p=>p.due))
  for(const p of e.payments){
   const y=Number(p.paid.slice(0,4));add(actual,y,p.cents);add(projected,y,p.cents)
   if(y===year){add(byCategory,p.category,p.cents);add(byService,p.service||'Unassigned',p.cents)}
  }
  if(!e.planned&&e.startDate<=today&&(!e.cancelDate||e.cancelDate>today))annualRecurring+=(e.renewalCents??e.cents)*annualFactors[e.frequency]
  for(const due of dueDates(e,current+'-01-01',(current+1)+'-12-31')){
   if(paid.has(due)||due<today)continue
   const cents=due===e.startDate?e.cents:(e.renewalCents??e.cents)
   add(projected,Number(due.slice(0,4)),cents)
   upcoming.push({id:e.id,name:e.name,date:due,cents,planned:e.planned})
  }
  if(e.renewalDate>=today&&(!e.cancelDate||e.renewalDate<e.cancelDate))renewals.push({id:e.id,name:e.name,date:e.renewalDate})
 }
 const sorted=arr=>arr.sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name))
 return {year,current,actual:actual.get(year)||0,currentProjection:projected.get(current)||0,nextProjection:projected.get(current+1)||0,annualRecurring,monthlyRecurring:Math.round(annualRecurring/12),byCategory:[...byCategory],byService:[...byService],upcoming:sorted(upcoming),renewals:sorted(renewals)}
}
export function budgetValue(value){return value===null?null:money(value,true)}
