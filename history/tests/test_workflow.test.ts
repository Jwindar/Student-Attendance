import {expect,it} from 'vitest'
import {fixture} from '../../core/tests/fixture'

async function setup(){
 const {db,call}=await fixture()
 const term=(await call('/terms',{year:'2026',semester:'1'})).body.id
 const root='/terms/'+term
 await db.prepare("INSERT INTO people(id,number,surname,given,name) VALUES('p','01','A','B','A B'),('q','02','C','D','C D')").run()
 await db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES(?,'p',1,0,'A B'),(?,'q',1,0,'C D')").bind(term,term).run()
 const day='/days/'+(await call(root+'/days',{title:'Day',date:'2026-12-21',sessions:['AM']})).body.id
 const rev=(await call(day+'/open',{version:1})).body.revisionId
 const history=root+'/groups/1/history'
 const checkpoint=(await call(root+'/groups/1/sheet')).body.days[0].checkpoints[0].id
 const check=(send=call)=>send(day+'/checks',{checks:[{person:'p',checkpoint,value:'checked',version:0}]})
 return {db,call,term,root,day,rev,history,checkpoint,check}
}
it('test_restore_safe',async()=>{
 const {call,term,root,day,rev,history,checkpoint,check}=await setup()
 const base='/history/'+rev+'/restore/'
 const preview=async()=>(await call(base+'preview',{term,group:'1'})).body
 const confirm=(token:string)=>call(base+'confirm',{token,reason:'Correction'})
 const edit=await check()
 const stale=await preview()
 expect((await call(day,{version:2,rates:{student:{AM_IN:1200}}},'PATCH')).status).toBe(200)
 expect((await call(root+'/roster/q',{group:'2',year:2,version:1},'PATCH')).status).toBe(200)
 expect((await confirm(stale.token)).status).toBe(409)
 const fresh=await preview()
 expect(fresh.flags).toEqual(expect.arrayContaining(['rates','membership']))
 expect(fresh.count).toBe(1)
 expect((await confirm(fresh.token)).status).toBe(200)
 const old=(await call(history+'?at='+edit.body.revisionId)).body
 expect(old.sheet.rows).toHaveLength(2)
 expect(old.sheet.rows[0].cells[checkpoint].value).toBe('checked')
 const now=(await call(history)).body
 expect(now.sheet.rows[0].cells[checkpoint].value).toBe('unchecked')
 expect((await call(history+'/cell?person=p&checkpoint='+checkpoint)).body.entries).toHaveLength(2)
})
it('reserves history for admins and lets editors undo their own latest check',async()=>{
 const {term,history,check}=await setup()
 const {call}=await fixture('officer')
 expect((await call(history)).status).toBe(403)
 const edit=await check(call)
 const path='/history/'+edit.body.revisionId+'/undo'
 const input={term,group:'1',reason:'Misclick'}
 expect((await (await fixture('officer')).call(path,input)).status).toBe(403)
 expect((await call(path,input)).status).toBe(200)
 expect((await call(path,input)).status).toBe(409)
})

it('requires reopening and leaves posted charges intact until refinalization',async()=>{
 const {term,history,day,rev,check,call}=await setup()
 await check()
 const {token}=(await call(day+'/finalize/preview',{})).body
 const posted=await call(day+'/finalize/confirm',{token})
 const path='/history/'+rev+'/restore/'
 const preview=async()=>(await call(path+'preview',{term,group:'1'})).body
 expect((await preview()).flags).toContain('reopen')
 await call(day+'/reopen',{reason:'Correction',version:posted.body.version})
 const result=await preview()
 expect(result.delta).toBe(2500)
 expect((await call(path+'confirm',{token:result.token,reason:'Correction'})).status).toBe(200)
 expect((await call(history)).body.sheet.totals.fines).toBe(7500)
 expect((await call(history+'?at='+rev)).body.sheet.totals.fines).toBe(0)
})

it('pages without duplicates and scopes activation changes to the requested term',async()=>{
 const {call,history,term}=await setup()
 await call('/terms/'+term+'/state',{action:'activate',version:1,expectedActive:null})
 const other=await call('/terms',{year:'2027',semester:'2',active:true})
 const page=(await call(history+'?limit=1')).body
 expect(page.versions).toHaveLength(1)
 expect(page.at).toBe(other.body.revisionId)
 expect(page.changes).toHaveLength(1)
 expect(page.changes[0].after.id).toBe(term)
 expect(page.next).toBeTruthy()
 const older=(await call(history+'?limit=1&cursor='+page.next)).body
 expect(older.at).not.toBe(page.at)
 expect(older.versions[0].current).toBe(false)
})
it('rejects an expired preview retry',async()=>{
 const {call,term,rev,db}=await setup()
 const preview=()=>call('/history/'+rev+'/restore/preview',{term,group:'1'},'POST','repeat')
 expect((await preview()).status).toBe(200)
 await db.prepare('UPDATE restore_previews SET expires=0').run()
 expect((await preview()).status).toBe(409)
})
it('filters on any day in a multi-day restoration',async()=>{
 const {call,root,history,check,term}=await setup()
 const id=(await call(root+'/days',{title:'Later',date:'2026-12-22',sessions:['AM']})).body.id
 const rev=(await call('/days/'+id+'/open',{version:1})).body.revisionId
 const checkpoint=(await call(root+'/groups/1/sheet')).body.days[1].checkpoints[0].id
 await check()
 await call('/days/'+id+'/checks',{checks:[{person:'p',checkpoint,value:'checked',version:0}]})
 const path='/history/'+rev+'/restore/'
 const {token,count}=(await call(path+'preview',{term,group:'1'})).body
 expect(count).toBe(2)
 const result=await call(path+'confirm',{token,reason:'Correction'})
 expect(result.status).toBe(200)
 const filtered=(await call(history+'?source=restore&day='+id)).body
 expect(filtered.versions.map((v:{id:string})=>v.id)).toEqual([result.body.revisionId])
})
