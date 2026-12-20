import {expect,it} from 'vitest'
import {fixture} from '../../core/tests/fixture'

async function setup(){
 const {db,call}=await fixture()
 const term=(await call('/terms',{year:'2026',semester:'1'})).body.id
 const path='/terms/'+term
 await db.prepare("INSERT INTO people(id,number,surname,given,name) VALUES('p','01','A','B','A B')").run()
 await db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES(?,'p',1,0,'A B')").bind(term).run()
 const {id}=(await call(path+'/days',{title:'Assembly',date:'2026-12-21',sessions:['PM'],uniform:true})).body
 expect((await call('/days/'+id+'/open',{version:1})).status).toBe(200)
 const sheet=path+'/groups/1/sheet'
 const start=(await call(sheet)).body
 const [first,second]=start.days[0].checkpoints
 const check={person:'p',checkpoint:first.id,value:'checked',version:0}
 return {db,call,sheet,start,check,second,save:'/days/'+id+'/checks'}
}

it('test_two_browsers',async()=>{
 const {call,sheet,start,check,save,second,db}=await setup()
 expect(start.days[0].checkpoints.map((c:any)=>c.kind)).toEqual(['PM_IN','PM_OUT','UNIFORM'])
 expect(start.rows[0].cells[check.checkpoint]).toMatchObject({value:'unchecked',version:0})
 expect((await call(sheet.replace('/1/','/2/'))).body.totals.fines).toBe(0)
 const other=(await fixture('officer',['1'])).call
 const retry=()=>call(save,{checks:[check]},'POST','winner')
 const saved=await retry()
 expect(saved.status).toBe(200)
 expect((await other(save,{checks:[{...check,checkpoint:second.id},{...check,value:'unchecked'}]})).status).toBe(409)
 expect(await retry()).toEqual(saved)
 expect(await db.prepare("SELECT COUNT(*) n FROM changes WHERE kind='cell'").first('n')).toBe(1)
 const delta=(await call(sheet+'?since='+start.revision)).body
 expect(delta.partial).toBe(true)
 expect(delta.rows[0].cells).toEqual({[check.checkpoint]:expect.objectContaining({value:'checked',version:1})})
 expect((await call(sheet+'?since='+delta.revision)).body.unchanged).toBe(true)
})

it('guards excuses, frozen and current groups, and finalized events',async()=>{
 const {db,call,check,save,sheet}=await setup()
 const excuse={...check,value:'excused'}
 expect((await call(save,{checks:[excuse]})).status).toBe(422)
 expect((await call(save,{checks:[{...excuse,reason:'Competition'}]})).status).toBe(200)
 await db.prepare('UPDATE memberships SET officer=1').run()
 const next={checks:[{...check,version:1}]}
 const scoped=(await fixture('officer',['officers'])).call
 expect((await scoped(save,next)).status).toBe(403)
 const moved=sheet.replace('/1/','/officers/')
 expect((await scoped(moved)).body.rows[0].cells).toEqual({})
 expect((await call(moved)).body.rows[0].cells[check.checkpoint].reason).toBe('Competition')
 await db.prepare("UPDATE days SET state='finalized'").run()
 expect((await call(save,next)).status).toBe(409)
})
