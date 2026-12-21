import {expect,it} from 'vitest'
import {fixture} from '../../core/tests/fixture'

const base={title:'Assembly',date:'2027-01-03',groups:['1'],sessions:['AM'],uniform:false,mode:'check'}
const windows={AM_IN:['06:00','09:00'],AM_OUT:['09:00','12:00'],PM_IN:['12:00','15:00'],PM_OUT:['15:00','18:00']}
async function setup(){
 const f=await fixture()
 const term=(await f.call('/terms',{year:'2026',semester:'1'})).body.id
 return {...f,term,path:'/terms/'+term+'/days'}
}

it('test_session_matrix',async()=>{
 const {call,path}=await setup()
 const settings=(await call('/settings')).body
 expect((await call('/settings',{...settings,windows:{...windows,AM_IN:['06:00','09:01']}},'PUT')).status).toBe(422)
 expect((await call('/settings',{...settings,windows},'PUT')).status).toBe(200)
 for(const [index,sessions] of [['AM'],['PM'],['AM','PM']].entries()){
   for(const uniform of [false,true]){
     const date='2027-02-0'+(index*2+Number(uniform)+1)
     expect((await call(path,{...base,date,sessions,uniform})).status).toBe(200)
   }
 }
 expect((await call(path,{...base,sessions:[]})).status).toBe(422)
 const updated=(await call('/settings')).body
 updated.rates.student.AM_IN=-1
 expect((await call(path,{...base,rates:updated.rates})).status).toBe(422)
 updated.rates.student.AM_IN=0
 updated.windows.AM_IN[0]='05:00'
 expect((await call('/settings',updated,'PUT')).status).toBe(200)
 const rows=(await call(path)).body.days
 expect(rows.map((x:any)=>x.checkpoints.length)).toEqual([2,3,2,3,4,5])
 expect(rows[0].windows).toEqual(windows)
 expect(rows[0].maximum).toEqual({student:5000,officer:10000})
 expect(rows[5].maximum).toEqual({student:20000,officer:30000})
 expect((await (await fixture('officer')).call(path,base)).status).toBe(403)
})

it('preserves checkpoint IDs and eligibility through transfers and reviewed corrections',async()=>{
 const {db,call,path,term}=await setup()
 await db.prepare("INSERT INTO people(id,number,surname,given,name) VALUES('p','01','A','B','A B')").run()
 await db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES(?,'p',1,0,'A B')").bind(term).run()
 const {id}=(await call(path,base)).body
 const url='/days/'+id
 const get=async()=>(await call(path)).body.days[0]
 const checks=(await get()).checkpoints
 expect((await call(url,{version:1,uniform:true},'PATCH')).status).toBe(200)
 expect((await get()).checkpoints.slice(0,2)).toEqual(checks)
 expect((await call(url+'/open',{version:2})).status).toBe(200)
 await db.prepare("UPDATE memberships SET officer=1 WHERE person_id='p'").run()
 expect(await db.prepare('SELECT group_id,officer FROM eligibility').first()).toEqual({group_id:'1',officer:0})
 expect((await call(url,{version:3,sessions:['PM']},'PATCH')).status).toBe(409)
 const data={person:'p',eligible:false,version:3}
 expect((await call(url+'/eligibility/preview',data)).status).toBe(422)
 const request={...data,reason:'Transferred early'}
 const preview=(body=request)=>call(url+'/eligibility/preview',body,'POST','review-1')
 const result=await preview()
 const {token,maximum}=result.body
 expect(await preview()).toEqual(result)
 expect((await preview({...request,reason:'Changed'})).status).toBe(409)
 // Simulate expiry after lookup, during confirmation's atomic batch.
 await db.prepare("CREATE TRIGGER expire_preview AFTER INSERT ON revisions BEGIN UPDATE eligibility_previews SET expires=0; END").run()
 expect((await call(url+'/eligibility/confirm',{token})).status).toBe(409)
 expect(await db.prepare('SELECT active FROM eligibility').first('active')).toBe(1)
 await db.prepare("DROP TRIGGER expire_preview").run()
 expect(maximum).toBe(15000)
 expect((await call(url+'/eligibility/confirm',{token})).status).toBe(200)
 expect(await db.prepare('SELECT active FROM eligibility').first('active')).toBe(0)
 expect(await preview()).toEqual(result)
 expect((await call(url+'/eligibility/confirm',{token})).status).toBe(409)
})

it('deletes events with unpaid fines and blocks non-admins, stale versions, or paid events',async()=>{
 const {db,call,path,term}=await setup()
 await db.prepare("INSERT INTO people(id,number,surname,given,name) VALUES('p','01','A','B','A B')").run()
 await db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES(?,'p',1,0,'A B')").bind(term).run()
 const make=async(title:string,date:string)=>{
  const id=(await call(path,{...base,title,date,mode:'flat',rates:{student:{FLAT:10000}}})).body.id
  await call('/days/'+id+'/open',{version:1})
  const cp=await db.prepare('SELECT id FROM checkpoints WHERE day_id=? LIMIT 1').bind(id).first<string>('id')
  await call('/days/'+id+'/checks',{checks:[{person:'p',checkpoint:cp,value:'checked',version:0}]})
  const fin=(await call('/days/'+id+'/finalize/preview',{})).body
  expect((await call('/days/'+id+'/finalize/confirm',{token:fin.token})).status).toBe(200)
  return id
 }
 const unpaid=await make('Unpaid','2027-03-01')
 expect((await (await fixture('officer')).call('/days/'+unpaid,{version:3,reason:'No'},'DELETE')).status).toBe(403)
 expect((await call('/days/'+unpaid,{version:3,reason:'   '},'DELETE')).status).toBe(422)
 expect((await call('/days/'+unpaid,{version:99,reason:'Mistake'},'DELETE')).status).toBe(409)
 const del=()=>call('/days/'+unpaid,{version:3,reason:'Cancelled'},'DELETE','del-day-key')
 const removed=await del()
 expect(removed.status).toBe(200)
 expect(await del()).toEqual(removed)
 expect((await call('/days/'+unpaid,{version:3,reason:'Again'},'DELETE')).status).toBe(404)
 expect(await db.prepare('PRAGMA foreign_key_check').first()).toBeNull()
 for(const table of ['days','checkpoints','eligibility','cells','obligations']){
  const col=table==='days'?'id':'day_id'
  expect(await db.prepare(`SELECT count(*) n FROM ${table} WHERE ${col}=?`).bind(unpaid).first('n')).toBe(0)
 }
 const paid=await make('Paid','2027-03-02')
 const ledger='/terms/'+term+'/people/p/receipts'
 const version=(await call(ledger)).body.version
 expect((await call(ledger,{version,amount:10000,reference:'R1',collectedAt:'2027-03-02T01:00:00Z'})).status).toBe(200)
 expect((await call('/days/'+paid,{version:3,reason:'Cannot delete'},'DELETE')).status).toBe(409)
 expect(await db.prepare('SELECT count(*) n FROM days WHERE id=?').bind(paid).first('n')).toBe(1)
})
