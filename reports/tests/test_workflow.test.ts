import {expect,it} from 'vitest'
import {fixture} from '../../core/tests/fixture'

it('test_reconcile',async()=>{
 const {db,call}=await fixture()
 const source='/terms/'+(await call('/terms',{year:'2026',semester:'1',active:true})).body.id
 await db.prepare("INSERT INTO people(id,number,surname,given,name) VALUES('p','001','A','B','=A B')").run()
 await db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES(?,'p',3,1,'=A B')").bind(source.split('/')[2]).run()
 async function charge(root:string,amount:number){
   const settings={title:'Day',date:'2026-12-21',sessions:['AM'],mode:'flat',rates:{officer:{FLAT:amount}}}
   const day='/days/'+(await call(root+'/days',settings)).body.id
   const {token}=(await call(day+'/finalize/preview',{})).body
   expect((await call(day+'/finalize/confirm',{token})).status).toBe(200)
 }
 await charge(source,20000)
 const oldPath=source+'/people/p/receipts'
 const prepayment=await call(oldPath,{version:(await call(oldPath)).body.version,amount:5000,reference:'prior',collectedAt:'2026-12-21T00:00:00Z'})
 expect(prepayment.status).toBe(200)
 const options={year:'2026',semester:'2',active:true,copy:true,promote:true,retainOfficers:true,carry:true,includeGraduates:true}
 const {token}=(await call(source+'/rollover/preview',options)).body
 const root='/terms/'+(await call(source+'/rollover/confirm',{token})).body.id
 const amounts=async(path:string)=>(await call(path+'/summary')).body.totals
 expect(await amounts(source)).toMatchObject({paid:5000,collected:5000,transferred:15000,due:0})
 expect(await amounts(root)).toMatchObject({opening:15000,due:15000,collected:0})
 expect((await call('/receipts/'+prepayment.body.id+'/reverse',{version:(await call(oldPath)).body.version,reason:'Wrong entry'})).status).toBe(200)
 expect(await amounts(source)).toMatchObject({paid:0,collected:0,transferred:20000,due:0})
 expect(await amounts(root)).toMatchObject({opening:20000,due:20000,collected:0})
 expect((await call(root+'/people/p/receipts')).body.due).toBe(20000)
 await charge(root,35000)
 const path=root+'/people/p/receipts'
 const version=(await call(path)).body.version
 const receipt=await call(path,{version,amount:15000,reference:'001',collectedAt:'2026-12-21T01:30:00Z'})
 expect(receipt.status).toBe(200)
 const totals={opening:20000,charges:35000,adjustments:0,paid:15000,credit:0,due:40000,collected:15000}
 expect((await call(root+'/summary')).body).toMatchObject({rows:[{id:'p',group:'officers',summaryOnly:false,...totals}],totals})
 expect((await call(source+'/summary')).body.totals).toMatchObject({due:0,transferred:20000,collected:0})
 for(const format of ['xlsx','pdf']){
   const {rows}=(await call(root+'/export?report=summary&format='+format)).body
   expect(rows[1][0]).toBe('=A B')
   expect(rows.at(-1).slice(-8)).toEqual([200,350,0,150,0,0,400,150])
 }
 const limited=await fixture('treasurer',['3'])
 expect((await limited.call(root+'/summary')).status).toBe(403)
 expect((await limited.call(root+'/summary?group=officers')).status).toBe(403)
 expect((await limited.call(root+'/summary?group=3')).body.rows).toEqual([])
 expect((await call('/receipts/'+receipt.body.id+'/reverse',{version:(await call(path)).body.version,reason:'Error'})).status).toBe(200)
 expect((await call(root+'/summary')).body.totals).toMatchObject({due:55000,collected:0})
 await db.prepare('UPDATE memberships SET officer=0,year=3 WHERE term_id=?').bind(root.split('/')[2]).run()
 expect((await limited.call(root+'/summary?group=3')).body.totals.due).toBe(0)
 const old=await fixture('treasurer',['officers'])
 expect((await old.call(root+'/summary?group=officers')).body.rows).toEqual([])
 const full=await fixture('treasurer',['1','2','3','4','officers'])
 expect((await full.call(root+'/summary')).status).toBe(200)
})

it('exports only enabled attendance columns, with paginated rows and a final total',async()=>{
 const {db,call}=await fixture()
 const term=(await call('/terms',{year:'2026',semester:'1'})).body.id
 for(const id of ['a','b']){
   await db.prepare("INSERT INTO people(id,number,surname,given,name) VALUES(?,?,'A','B',?)").bind(id,'00'+id,id).run()
   await db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES(?,?,1,0,?)").bind(term,id,id).run()
 }
 const root='/terms/'+term
 const day=(await call(root+'/days',{title:'Day',date:'2026-12-21',sessions:['PM'],uniform:false})).body.id
 const path=root+'/export?report=attendance&format=xlsx&group=1&limit=1'
 expect((await (await fixture('viewer')).call(path)).status).toBe(403)
 const page=(await call(path)).body
 expect(page.next).toBe(1)
 expect(page.rows[1]).toEqual(['a','unchecked','unchecked',0])
 expect(page.revision).toEqual(expect.any(String))
 expect((await call(path+'&offset=1')).status).toBe(409)
 const next=path+'&offset=1&revision='+page.revision
 const last=(await call(next)).body
 expect(last.revision).toBe(page.revision)
 expect(last.next).toBeNull()
 const checkpoint=(await call(root+'/groups/1/sheet')).body.days[0].checkpoints[0].id
 expect((await call('/days/'+day+'/checks',{checks:[{person:'b',checkpoint,value:'checked',version:0}]})).status).toBe(200)
 expect((await call(next)).status).toBe(409)
 expect(last.rows[0]).toEqual(page.rows[0])
 expect(last.rows[2]).toEqual(['Total','','',0])
})

it('excludes unreviewed and reopened event fines from summary and attendance sheet',async()=>{
 const {db,call}=await fixture()
 const term=(await call('/terms',{year:'2026',semester:'1'})).body.id
 const root='/terms/'+term
 await db.prepare("INSERT INTO people(id,number,surname,given,name) VALUES('p','001','Cruz','Ana','Cruz, Ana')").run()
 await db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES(?,'p',1,0,'Cruz, Ana')").bind(term).run()
 const d1='/days/'+(await call(root+'/days',{title:'Event 1',date:'2026-12-21',sessions:['AM','PM'],uniform:false})).body.id
 const d2='/days/'+(await call(root+'/days',{title:'Event 2',date:'2026-12-22',sessions:['AM','PM'],uniform:false})).body.id
 const totals=async()=>({
  summary:(await call(root+'/summary')).body.totals,
  sheet:(await call(root+'/groups/1/sheet')).body.totals.fines
 })
 const fin=async(day:string)=>{
  const {token}=(await call(day+'/finalize/preview',{})).body
  const res=await call(day+'/finalize/confirm',{token})
  expect(res.status).toBe(200)
  return res.body.version
 }
 const before=await totals()
 expect(before.summary).toMatchObject({charges:0,due:0})
 expect(before.sheet).toBe(0)
 const v1=await fin(d1)
 const one=await totals()
 expect(one.summary).toMatchObject({charges:10000,due:10000})
 expect(one.sheet).toBe(10000)
 const v2=await fin(d2)
 const two=await totals()
 expect(two.summary).toMatchObject({charges:20000,due:20000})
 expect(two.sheet).toBe(20000)
 expect((await call(d2+'/reopen',{version:v2,reason:'Recheck'})).status).toBe(200)
 const reopenedOne=await totals()
 expect(reopenedOne.summary).toMatchObject({charges:10000,due:10000})
 expect(reopenedOne.sheet).toBe(10000)
 expect((await call(d1+'/reopen',{version:v1,reason:'Recheck'})).status).toBe(200)
 const reopenedAll=await totals()
 expect(reopenedAll.summary).toMatchObject({charges:0,due:0})
 expect(reopenedAll.sheet).toBe(0)
})
