import {expect,it} from 'vitest'
import {fixture} from '../../core/tests/fixture'

async function setup(){
 const {db,call}=await fixture()
 const term=(await call('/terms',{year:'2026',semester:'1'})).body.id
 const path='/terms/'+term
 await db.prepare("INSERT INTO people(id,number,surname,given,name) VALUES('p','01','A','B','A B'),('q','02','C','D','C D')").run()
 await db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES(?,'p',1,0,'A B'),(?,'q',2,1,'C D')").bind(term,term).run()
 let n=0
 async function open(settings={}){
   const {id}=(await call(path+'/days',{title:'Test '+ ++n,date:'2026-12-21',sessions:['AM','PM'],...settings})).body
   const url='/days/'+id
   expect((await call(url+'/open',{version:1})).status).toBe(200)
   return url
 }
 const sheet=async()=>(await call(path+'/groups/1/sheet')).body
 return {db,call,open,sheet}
}

it('test_rate_matrix',async()=>{
 const {call,open,sheet}=await setup()
 const student={AM_IN:25000,AM_OUT:25000,PM_IN:25000,PM_OUT:25000,FLAT:25000}
 async function preview(settings:object,amount:number,officer?:number){
   const url=await open(settings)
   const {body,status}=await call(url+'/finalize/preview',{})
   expect(status).toBe(200)
   expect(body.groups).toContainEqual(expect.objectContaining({group:'1',delta:amount,affected:1}))
   if(officer!==undefined) expect(body.groups).toContainEqual(expect.objectContaining({group:'officers',delta:officer}))
   return {confirm:url+'/finalize/confirm',token:body.token}
 }
 const {confirm,token}=await preview({uniform:true},20000,30000)
 await preview({sessions:['PM']},5000,10000)
 await preview({rates:{student}},100000)
 await preview({rates:{student},mode:'flat'},25000)
 expect((await sheet()).totals.fines).toBe(0)
 const post=()=>call(confirm,{token},'POST','once')
 const saved=await post()
 expect(saved.status).toBe(200)
 expect(await post()).toEqual(saved)
 expect((await call(confirm,{token})).status).toBe(409)
 expect((await sheet()).totals.fines).toBe(20000)
})

it('guards changed checks, excludes excuses and ineligible people, and adjusts once',async()=>{
 const {call,open,sheet,db}=await setup()
 const url=await open({groups:['1'],sessions:['AM']})
 const preview=async()=>(await call(url+'/finalize/preview',{})).body
 const confirm=(token:string)=>call(url+'/finalize/confirm',{token})
 const stale=await preview()
 expect(stale.delta).toBe(5000)
 const checkpoint=(await sheet()).days[0].checkpoints[0].id
 await call(url+'/checks',{checks:[{person:'p',checkpoint,value:'excused',reason:'clinic',version:0}]})
 expect((await confirm(stale.token)).status).toBe(409)
 const fresh=await preview()
 expect(fresh.delta).toBe(2500)
 const saved=await confirm(fresh.token)
 const opened=await call(url+'/reopen',{version:saved.body.version,reason:'correction'})
 expect((await call(url,{version:opened.body.version,rates:{student:{AM_OUT:0}}},'PATCH')).status).toBe(200)
 expect((await sheet()).totals.fines).toBe(2500)
 const revised=await preview()
 expect(revised.delta).toBe(-2500)
 expect((await confirm(revised.token)).status).toBe(200)
 expect((await sheet()).totals.fines).toBe(0)
 expect(await db.prepare('SELECT amount FROM adjustments').first('amount')).toBe(-2500)
})

it('restricts finalization to the previewing admin and enforces expiry',async()=>{
 const {db,call,open,sheet}=await setup()
 const path=(await open())+'/finalize/'
 const {token}= (await call(path+'preview',{})).body
 expect((await (await fixture('officer')).call(path+'preview',{})).status).toBe(403)
 expect((await (await fixture()).call(path+'confirm',{token})).status).toBe(409)
 await db.prepare('UPDATE billing_previews SET expires=0').run()
 expect((await call(path+'confirm',{token})).status).toBe(409)
 expect((await sheet()).totals.fines).toBe(0)
})

it('reserves billing keys across days, previews and postings',async()=>{
 const {call,open,sheet}=await setup()
 const a=await open()+'/finalize/', b=await open()+'/finalize/'
 const preview=()=>call(a+'preview',{},'POST','shared')
 const first=await preview()
 expect(first.status).toBe(200)
 expect(await preview()).toEqual(first)
 expect((await call(b+'preview',{},'POST','shared')).status).toBe(409)
 const payload={token:first.body.token}
 expect((await call(a+'confirm',payload,'POST','shared')).status).toBe(409)
 expect((await sheet()).totals.fines).toBe(0)
 expect((await call(a+'confirm',payload,'POST','saved')).status).toBe(200)
 expect((await call(b+'preview',{},'POST','saved')).status).toBe(409)
})
