const invalid=message=>{throw Object.assign(new Error(message),{status:400})}
export const isWindow=r=>r?.type==='maintenance'||r?.status==='Scheduled'
export const targetsOf=r=>r.targets??(r.service?[r.service]:[])
export function phase(r,now){
 if(r.status==='Canceled')return 'Canceled'
 if(r.status==='Completed'||now>=r.endsAt)return 'Completed'
 return now<r.startsAt?'Upcoming':'Ongoing'
}
export function applies(r,now,...ids){
 const targets=targetsOf(r)
 return isWindow(r)&&phase(r,now)==='Ongoing'&&(!targets.length||ids.some(id=>targets.includes(id)))
}
export function changeWindow(old,input,action,now){
 if(old&&!isWindow(old))invalid('This record is an incident')
 const previous=old&&phase(old,now)
 const d={...old,type:'maintenance',status:'Scheduled',revision:(old?.revision||0)+1}
 if(action==='save'){
  if(previous==='Completed'||previous==='Canceled')invalid('This maintenance event has ended')
  const {name,description,impact,startsAt,endsAt,targets,public:published}=input
  if(typeof name!=='string'||!name.trim()||name.length>200||typeof description!=='string'||description.length>2000||typeof impact!=='string'||!impact.trim()||impact.length>500||typeof published!=='boolean')invalid('Enter a title, expected impact and valid publication setting')
  if(!Array.isArray(targets)||targets.length>100||targets.some(id=>typeof id!=='string'||!id||id.length>128))invalid('Invalid service selection')
  if(!Number.isSafeInteger(startsAt)||!Number.isSafeInteger(endsAt)||startsAt<=0||endsAt<=startsAt||endsAt<=now||endsAt>253402300799)invalid('End time must follow the start and be in the future')
  if(previous==='Ongoing'&&startsAt!==old.startsAt)invalid('The start of ongoing maintenance cannot be changed')
  delete d.service
  return {...d,name:name.trim(),description:description.trim(),impact:impact.trim(),startsAt,endsAt,targets:[...new Set(targets)],public:published}
 }
 if(action==='start'&&previous==='Upcoming')d.startsAt=now
 else if(action==='cancel'&&previous==='Upcoming')d.status='Canceled'
 else if(action==='complete'&&previous==='Ongoing'){d.status='Completed';d.endsAt=now}
 else if(action==='extend'&&previous==='Ongoing'&&Number.isSafeInteger(input.endsAt)&&input.endsAt>old.endsAt&&input.endsAt<=253402300799)d.endsAt=input.endsAt
 else invalid('Action is unavailable for this maintenance window')
 return d
}
