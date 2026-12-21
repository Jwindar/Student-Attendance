import {expect,it} from 'vitest'
import {fixture} from '../../core/tests/fixture'

it('test_payment_race',async()=>{
 const {db,call}=await fixture()
 const term=(await call('/terms',{year:'2026',semester:'1'})).body.id
 const root='/terms/'+term, path=root+'/people/p/receipts'
 await db.prepare("INSERT INTO people(id,number,surname,given,name) VALUES('p','001','A','B','A B')").run()
 await db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES(?,'p',1,0,'A B')").bind(term).run()
 const day='/days/'+(await call(root+'/days',{title:'Test',date:'2026-12-21',sessions:['AM','PM'],uniform:true})).body.id
 const initial=(await call(day+'/open',{version:1})).body.revisionId
 const token=(await call(day+'/finalize/preview',{})).body.token
 const posted=(await call(day+'/finalize/confirm',{token})).body
 const version=(await call(path)).body.version
 expect(typeof version).toBe("string")
 const payment={version,amount:15000,reference:'001',collectedAt:'2026-12-21T01:30:00Z'}
 const officer=await fixture('officer')
 expect((await officer.call(path,payment)).status).toBe(403)
 expect((await officer.call(path)).status).toBe(403)
 expect((await call(path,{...payment,amount:20001})).status).toBe(422)
 const cashier=await fixture('treasurer')
 const pay=(key:string)=>cashier.call(path,payment,'POST',key)
 const attempts=await Promise.all(['a','b'].map(pay))
 const index=attempts.findIndex(r=>r.status===200)
 expect(attempts.filter(r=>r.status===200)).toHaveLength(1)
 expect(attempts[1-index].status).toBe(409)
 expect((await call(path,{...payment,amount:1})).status).toBe(409)
 const saved=attempts[index]
 expect(await pay(['a','b'][index])).toEqual(saved)
 expect(await db.prepare('SELECT SUM(amount) FROM allocations').first('SUM(amount)')).toBe(15000)
 const history=async()=>(await call(path)).body
 const before=await history()
 expect(before).toMatchObject({due:5000,credit:0,receipts:[{amount:15000,collector:cashier.actor.name,reversed:false}]})
 await call(day+'/reopen',{version:posted.version,reason:'Check'})
 const checkpoint=(await call(root+'/groups/1/sheet')).body.days[0].checkpoints[0].id
 await call(day+'/checks',{checks:[{person:'p',checkpoint,value:'checked',version:0}]})
 const restore='/history/'+initial+'/restore/'
 const preview=(await call(restore+'preview',{term,group:'1'})).body
 expect(preview.count).toBe(1)
 expect((await call(restore+'confirm',{token:preview.token,reason:'Restore'})).status).toBe(200)
 expect(await history()).toEqual(before)
 const reverse=(key:string,expected=before.version)=>call('/receipts/'+saved.body.id+'/reverse',{version:expected,reason:'Incorrect receipt'},'POST',key)
 expect((await reverse('stale',version)).status).toBe(409)
 const reversed=await reverse('once')
 expect(reversed.status).toBe(200)
 expect(await reverse('once')).toEqual(reversed)
 expect((await reverse('again',(await history()).version)).status).toBe(409)
 expect(await history()).toMatchObject({due:20000,receipts:[{reversed:true}]})
 const current=(await history()).version
 const next=await call(path,{...payment,amount:100,version:current})
 expect(next.status).toBe(200)
 const debt=next.body.allocations[0].obligationId
 await db.prepare("INSERT INTO adjustments SELECT 'correction',id,-amount,? FROM obligations WHERE id=?").bind(posted.revisionId,debt).run()
 const corrected=await history()
 expect(corrected.credit).toBe(100)
 expect(corrected.due).toBe(20000-Number(await db.prepare('SELECT amount FROM obligations WHERE id=?').bind(debt).first('amount')))
})
