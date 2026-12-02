import test from 'node:test'
import assert from 'node:assert/strict'
import {dueDates,financeReport,updateExpense} from '../src/finance.js'
import {api,digest} from '../src/core.js'
import {database} from '../src/sqlite.js'
import {pixileIdentityKey} from '../src/oidc.js'
const today='2026-12-01'
const base={action:'save',name:'Hosting',category:'Infrastructure',service:'Studio',notes:'private ledger note',startDate:'2026-12-01',frequency:'monthly',cents:1099,planned:false}
const expense=input=>({...updateExpense(null,{...base,...input},today),id:'hosting'})
test('Calendar schedules retain their billing anchor across short months, leap years and cancellation',()=>{
 const dates=(input,from,to)=>[...dueDates(expense(input),from,to)]
 assert.deepEqual(dates({startDate:'2024-01-31'},'2024-02-01','2024-04-30'),['2024-02-29','2024-03-31','2024-04-30'])
 assert.deepEqual(dates({frequency:'annual',startDate:'2024-02-29'},'2025-01-01','2025-12-31'),['2025-02-28'])
 assert.deepEqual(dates({frequency:'quarterly',startDate:'2025-10-31',cancelDate:'2026-07-31'},'2026-01-01','2026-12-31'),['2026-01-31','2026-04-30'])
 for(const [freq,count] of [['weekly',53],['biweekly',27],['once',1]])assert.equal(dates({frequency:freq,startDate:'2026-01-01'},'2026-01-01','2026-12-31').length,count)
})
test('Paid occurrences are counted once and actuals use payment date, amount and historical classification',()=>{
 let e=expense({})
 let report=()=>financeReport([e],2026,today)
 assert.equal(report().actual,0);assert.equal(report().currentProjection,1099)
 e=updateExpense(e,{action:'payment',due:'2026-12-01',paid:'2026-11-30',cents:975},today)
 assert.equal(report().actual,975);assert.equal(report().currentProjection,975);assert.equal(report().nextProjection,1099*12)
 e=updateExpense(e,{...base,cents:2099,category:'New category'},today)
 assert.deepEqual(report().byCategory,[['Infrastructure',975]])
 assert.deepEqual(report().byService,[['Studio',975]])
 e=updateExpense(e,{action:'payment',due:'2026-12-01',paid:'2026-12-01',cents:955},today)
 assert.equal(e.payments.length,1);assert.equal(report().actual,955)
 e=updateExpense(e,{action:'payment',due:'2027-01-01',paid:today,cents:2099},today)
 assert.equal(report().nextProjection,2099*11);assert.equal(report().annualRecurring,2099*12)
 assert.throws(()=>updateExpense(e,{action:'payment',due:'2027-01-05',paid:today,cents:100},today))
 assert.throws(()=>expense({startDate:'2026-02-30'}))
})
test('Plans and renewal reminders do not inflate actuals or committed recurring costs',()=>{
 const planned=expense({planned:true,frequency:'once',startDate:'2027-01-04',renewalDate:'2027-02-01',cents:1500})
 const recurring=expense({frequency:'weekly',cents:1200,cancelDate:'2026-12-15'})
 const r=financeReport([planned,recurring],2025,today)
 assert.equal(r.actual,0);assert.equal(r.currentProjection,2400);assert.equal(r.nextProjection,1500)
 assert.equal(r.annualRecurring,62400);assert.equal(r.monthlyRecurring,5200)
 assert.equal(r.renewals.length,1)
})
test('Financial requires an authorized admin, checks revisions and CSRF, and never projects to public status',async()=>{
 const origin='https://admin.pixile.co',db=database(':memory:'),e={ORIGIN:origin,DB:db,AUDIT_KEY:'x'.repeat(32),PIXILE_OWNER_SUB:'owner'}
 const insert=(k,id,v)=>db.sql.prepare('INSERT INTO records VALUES(?,?,?)').run(k,id,JSON.stringify(v))
 const tok='test';insert('accounts','owner',{name:'Owner',role:'Owner',status:'Active'});insert('oidc-link',await pixileIdentityKey('owner'),{subject:'owner'})
 db.sql.prepare('INSERT INTO sessions VALUES(?,?,?,?,?)').run(await digest(tok),'owner',Math.floor(Date.now()/1000)+3600,10,'csrf')
 const headers={origin,cookie:'__Host-pixile='+tok,'content-type':'application/json','x-csrf-token':'csrf'}
 const call=(data,h=headers,path='/api/financial?year=2026')=>api(new Request(origin+path,{method:data?'POST':'GET',headers:h,body:data&&JSON.stringify(data)}),e)
 assert.equal((await call(null,{})).status,401)
 assert.equal((await call({...base,id:'item',revision:0},{...headers,'x-csrf-token':'invalid'})).status,403)
 assert.equal((await call({...base,id:'item',revision:0})).status,200)
 assert.equal((await call({...base,id:'item',revision:0})).status,409)
 assert.equal((await call({action:'budget',revision:0,cents:10000})).status,200)
 const data=await(await call()).json();assert.equal(data.budget.cents,10000);assert.equal(data.expenses[0].notes,base.notes)
 assert.deepEqual((await(await call(null,{},'/api/v1/status')).json()).services,[])
 assert.doesNotMatch(await(await call(null,{},'/api/v1/status')).text(),/Hosting|private ledger|budget|1099|expense/)
 assert.equal((await call({action:'delete',id:'item',revision:1})).status,200);assert.equal((await(await call()).json()).expenses.length,0)
 db.sql.prepare("UPDATE records SET data=? WHERE kind='accounts' AND id='owner'").run(JSON.stringify({name:'Owner',role:'Developer',status:'Active'}))
 assert.equal((await call()).status,403);assert.equal((await call({...base,id:'other',revision:0})).status,403)
})
test('Discounted first charges and full-price renewals use distinct amounts',()=>{
 for(const [frequency,count] of [['monthly',12],['annual',1]]){
  const e=expense({frequency,cents:500,renewalCents:1000,paidFirst:true})
  const report=financeReport([e],2026,today)
  assert.equal(report.actual,500)
  assert.equal(report.currentProjection,500)
  assert.equal(report.nextProjection,1000*count)
  assert.equal(report.annualRecurring,1000*count)
  assert.equal(report.upcoming[0].cents,1000)
  const edited=updateExpense(e,{...base,frequency,renewalCents:null},today)
  assert.equal(financeReport([edited],2026,today).nextProjection,1099*count)
  assert.equal(edited.payments[0].cents,500)
 }
 assert.throws(()=>expense({renewalCents:-1}))
})
