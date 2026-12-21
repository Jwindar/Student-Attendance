import {test,expect} from 'vitest'
import {fixture} from '../../core/tests/fixture'

test('test_term_isolation',async()=>{
 const {call,db}=await fixture()
 const create=(semester:string)=>call('/terms',{year:'2026-2027',semester,active:true})
 const a=await create('1')
 expect(a.status).toBe(200)
 expect((await create('1')).status).toBe(409)
 const b=await create('2')
 const list=async()=> (await call('/terms')).body.terms
 expect(await list()).toMatchObject([{id:b.body.id,active:true},{id:a.body.id,active:false,version:2}])
 const state=(action:string,version:number,reason='')=>call('/terms/'+a.body.id+'/state',{action,version,reason})
 expect((await state('lock',1)).status).toBe(409)
 expect((await state('lock',2)).status).toBe(200)
 const {writable,writeGuard}=await import('../services')
 await expect(writable(db,a.body.id)).rejects.toMatchObject({status:409})
 expect((await state('unlock',3)).status).toBe(422)
 expect((await state('archive',3)).status).toBe(200)
 await expect(db.batch([writeGuard(db,a.body.id)])).rejects.toThrow()
 expect((await state('unarchive',4,'correction')).status).toBe(200)
 expect((await state('unlock',5,'correction')).status).toBe(200)
 await writable(db,a.body.id)
 expect((await call('/terms/'+a.body.id+'/state',{action:'activate',version:6,expectedActive:{id:b.body.id,version:1}})).status).toBe(200)
 expect(await list()).toMatchObject([{id:a.body.id,active:true},{id:b.body.id,active:false}])
 expect((await (await fixture('viewer')).call('/terms',{year:'2026-2027',semester:'3',active:true})).status).toBe(403)
})

test('two admins cannot replace the same active term using stale selections',async()=>{
 const {call}=await fixture()
 const other=await fixture()
 const create=(semester:string,active=false)=>call('/terms',{year:'2026',semester,active})
 const a=await create('1',true)
 const b=await create('2')
 const c=await create('3')
 const expectedActive={id:a.body.id,version:1}
 const change={action:'activate',version:1,expectedActive}
 expect((await call('/terms/'+b.body.id+'/state',change)).status).toBe(200)
 const path='/terms/'+c.body.id+'/state'
 expect((await other.call(path,change)).status).toBe(409)
 expect((await other.call(path,{...change,expectedActive:null})).status).toBe(409)
 expect((await other.call(path,{action:'activate',version:1})).status).toBe(422)
 expect((await other.call('/terms',{year:'2026',semester:'4',active:true,expectedActive})).status).toBe(409)
 const terms=(await call('/terms')).body.terms
 expect(terms).toHaveLength(3)
 expect(terms[0]).toMatchObject({id:b.body.id,active:true,version:2})
 expect((await other.call(path,{...change,expectedActive:{id:b.body.id,version:1}})).status).toBe(409)
})

test('activation accepts null when no term is active',async()=>{
 const {call}=await fixture()
 const a=await call('/terms',{year:'2026',semester:'1',active:false})
 const path='/terms/'+a.body.id+'/state'
 const change={action:'activate',version:1}
 expect((await call(path,{...change,expectedActive:{id:a.body.id}})).status).toBe(422)
 expect((await call(path,{...change,expectedActive:null})).status).toBe(200)
})

async function rolloverSetup(year=1){
 const {db,call}=await fixture()
 const source=(await call('/terms',{year:'2026',semester:'1',active:true})).body.id
 await db.prepare("INSERT INTO people(id,number,surname,given,name) VALUES('p','001','A','B','A B')").run()
 await db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES(?,'p',?,0,'A B')").bind(source,year).run()
 const post=async(day:string)=>{
   const {token}=(await call(day+'/finalize/preview',{})).body
   const saved=await call(day+'/finalize/confirm',{token})
   expect(saved.status).toBe(200)
   return saved.body.version
 }
 async function charge(term:string,amount:number){
   const settings={title:'Test',date:'2026-12-21',sessions:['AM'],mode:'flat',rates:{student:{FLAT:amount}}}
   const day='/days/'+(await call('/terms/'+term+'/days',settings)).body.id
   return {day,version:await post(day)}
 }
 const {day,version}=await charge(source,20000)
 const path='/terms/'+source+'/rollover/'
 const options={year:'2026',semester:'2',active:true,copy:true,promote:true,retainOfficers:false,carry:true,includeGraduates:true}
 const ledger=(term:string)=>'/terms/'+term+'/people/p/receipts'
 const pay=async(term:string)=>{
   const version=(await call(ledger(term))).body.version
   expect((await call(ledger(term),{version,amount:15000,reference:'001',collectedAt:'2026-12-21T01:30:00Z'})).status).toBe(200)
 }
 return {db,call,source,path,options,ledger,pay,charge,post,day,version}
}

test('test_linked_debt',async()=>{
 const {db,call,source,path,options,ledger,pay,charge,day,version}=await rolloverSetup()
 const preview=await call(path+'preview',options)
 expect(preview.body).toMatchObject({people:1,balance:20000,debtors:[{id:'p',name:'A B',number:'001',selected:true}]})
 const save=()=>call(path+'confirm',{token:preview.body.token},'POST','confirmed')
 const result=await save()
 expect(result.status).toBe(200)
 expect(await save()).toEqual(result)
 const next=result.body.id
 expect((await call('/terms/'+next+'/summary')).body.rows).toMatchObject([{id:'p',number:'001'}])
 expect((await call(ledger(source))).body.due).toBe(0)
 await charge(next,35000)
 await pay(next)
 expect((await call(ledger(next))).body.due).toBe(40000)
 expect(await db.prepare('SELECT outstanding FROM balances WHERE term_id=?').bind(source).first('outstanding')).toBe(5000)
 const reopened=(await call(day+'/reopen',{reason:'Correction',version})).body
 expect((await call(day,{version:reopened.version,rates:{student:{FLAT:10000}}},'PATCH')).status).toBe(200)
 const {token}=(await call(day+'/finalize/preview',{})).body
 const confirm=()=>call(day+'/finalize/confirm',{token})
 const state=async(action:string,version:number)=>{
   expect((await call('/terms/'+next+'/state',{action,version,reason:'Correction'})).status).toBe(200)
 }
 await state('lock',1)
 expect((await confirm()).status).toBe(409)
 await state('archive',2)
 expect((await confirm()).status).toBe(409)
 expect((await call(ledger(next))).body.due).toBe(40000)
 await state('unarchive',3)
 await state('unlock',4)
 expect((await confirm()).status).toBe(200)
 expect((await call(ledger(next))).body).toMatchObject({due:35000,credit:5000,receipts:[{amount:15000}]})
 expect(await db.prepare('SELECT amount FROM carry_links').first('amount')).toBe(20000)
 expect(await db.prepare('SELECT amount FROM adjustments').first('amount')).toBe(-10000)
})

test('rollover respects graduation, debtor choices, permissions and intervening payments',async()=>{
 const {db,call,source,path,options,pay}=await rolloverSetup(4)
 expect((await (await fixture('officer')).call(path+'preview',options)).status).toBe(403)
 const preview=async(extra={})=>(await call(path+'preview',{...options,graduates:['p'],...extra})).body
 expect(await preview({debtors:[]})).toMatchObject({balance:0,people:0,graduates:1})
 expect(await preview({includeGraduates:false})).toMatchObject({balance:0,excludedCount:1,excludedBalance:20000})
 const {token}=await preview()
 expect((await (await fixture()).call(path+'confirm',{token})).status).toBe(409)
 await pay(source)
 expect((await call(path+'confirm',{token})).status).toBe(409)
 const fresh=await preview({debtors:['p']})
 expect(fresh.balance).toBe(5000)
 const saved=await call(path+'confirm',{token:fresh.token})
 expect(saved.status).toBe(200)
 expect(await db.prepare('SELECT count(*) n FROM memberships WHERE term_id=?').bind(saved.body.id).first('n')).toBe(0)
 expect((await call(path+'confirm',{token:fresh.token})).status).toBe(409)
})

test('mixed fourth years stay in year four unless explicitly graduating, independent of debt',async()=>{
 const {db,call,source,path,options}=await rolloverSetup(4)
 await db.prepare("INSERT INTO people(id,number,surname,given,name) VALUES('q','002','C','D','C D')").run()
 await db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES(?,'q',4,1,'C D')").bind(source).run()
 const preview=async(extra={})=>(await call(path+'preview',{...options,retainOfficers:true,includeGraduates:false,...extra})).body
 expect(await preview()).toMatchObject({people:2,graduates:0,balance:20000,
   fourthYears:[{id:'p',number:'001',graduate:false},{id:'q',officer:true,graduate:false}]})
 expect(await preview({graduates:['q']})).toMatchObject({people:1,balance:20000,debtors:[{id:'p',graduate:false}]})
 const move=await preview({graduates:['p']})
 expect(move).toMatchObject({people:1,graduates:1,excludedCount:1,excludedBalance:20000,fourthYears:[{graduate:true},{graduate:false}]})
 const saved=await call(path+'confirm',{token:move.token})
 expect(saved.status).toBe(200)
 expect((await db.prepare('SELECT person_id,year,officer FROM memberships WHERE term_id=?').bind(saved.body.id).all()).results)
   .toEqual([{person_id:'q',year:4,officer:1}])
})

test('copy without promotion preserves year and counts all omitted debt',async()=>{
 const {db,call,path,options}=await rolloverSetup(3)
 const copy={...options,promote:false,carry:false}
 expect((await call(path+'preview',{...copy,graduates:['p']})).status).toBe(422)
 const preview=(await call(path+'preview',copy)).body
 expect(preview).toMatchObject({fourthYears:[],graduates:0,excludedBalance:20000,excludedCount:1})
 const saved=await call(path+'confirm',{token:preview.token})
 expect(await db.prepare('SELECT year FROM memberships WHERE term_id=?').bind(saved.body.id).first('year')).toBe(3)
})

test('large preview stores choices separately and replays the confirmed move',async()=>{
 const {db,call,source,path,options}=await rolloverSetup(4)
 await db.prepare(`INSERT INTO people(id,number,surname,given,name)
   WITH RECURSIVE nums(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM nums WHERE n<750)
   SELECT 'extra'||n,'N'||n,'Test','Person','Test Person '||n FROM nums`).run()
 await db.prepare(`INSERT INTO memberships(term_id,person_id,year,officer,name)
   SELECT ?,id,4,0,name FROM people WHERE id LIKE 'extra%'`).bind(source).run()
 const peek=()=>call(path+'preview',{...options,graduates:['extra1','extra750']},'POST','peek')
 const preview=await peek()
 expect(preview.body.fourthYears).toHaveLength(751)
 expect(preview.body.people).toBe(749)
 expect(await peek()).toEqual(preview)
 expect(Number(await db.prepare('SELECT length(summary) n FROM rollover_previews').first('n'))).toBeLessThan(500)
 const save=()=>call(path+'confirm',{token:preview.body.token},'POST','large')
 const saved=await save()
 expect(saved.status).toBe(200)
 expect(await db.prepare('SELECT count(*) n FROM rollover_choices').first('n')).toBe(0)
 expect(await save()).toEqual(saved)
})

test('admins can delete a semester with its records, with version, reason, role and idempotency checks',async()=>{
 const {db,call,source,pay}=await rolloverSetup()
 await pay(source)
 await db.prepare("INSERT INTO shares(id,term_id,mode,payments,digest,active,version) VALUES('sh',?,'sheet',0,'dig',1,1)").bind(source).run()
 await db.prepare("INSERT INTO lookup_codes(term_id,person_id,digest,version) VALUES(?,'p','code',1)").bind(source).run()
 expect((await (await fixture('officer')).call('/terms/'+source,{version:1,reason:'No'},'DELETE')).status).toBe(403)
 expect((await call('/terms/'+source,{version:1,reason:'   '},'DELETE')).status).toBe(422)
 expect((await call('/terms/'+source,{version:99,reason:'Created in error'},'DELETE')).status).toBe(409)
 const del=()=>call('/terms/'+source,{version:1,reason:'Created in error'},'DELETE','del-term-key')
 const result=await del()
 expect(result.status).toBe(200)
 expect(await del()).toEqual(result)
 expect((await call('/terms/'+source,{version:1,reason:'Again'},'DELETE')).status).toBe(404)
 expect((await call('/terms')).body.terms).toEqual([])
 expect(await db.prepare('PRAGMA foreign_key_check').first()).toBeNull()
 for(const table of ['memberships','days','eligibility','obligations','receipts','shares','lookup_codes']){
   expect(await db.prepare(`SELECT count(*) n FROM ${table} WHERE term_id=?`).bind(source).first('n')).toBe(0)
 }
 expect(await db.prepare("SELECT count(*) n FROM people WHERE id='p'").first('n')).toBe(1)
})

test('deleting a semester with cross-term carried balances is blocked',async()=>{
 const {call,source,path,options}=await rolloverSetup()
 const preview=await call(path+'preview',options)
 const saved=await call(path+'confirm',{token:preview.body.token})
 expect(saved.status).toBe(200)
 const next=saved.body.id
 expect((await call('/terms/'+source,{version:2,reason:'Remove'},'DELETE')).status).toBe(409)
 expect((await call('/terms/'+next,{version:1,reason:'Remove'},'DELETE')).status).toBe(409)
 expect((await call('/terms')).body.terms).toHaveLength(2)
})

test('graduate balances keep the identity carried into a summary-only semester',async()=>{
 const {call,source,path,options}=await rolloverSetup(4)
 const {token}=(await call(path+'preview',{...options,graduates:['p']})).body
 const next=(await call(path+'confirm',{token})).body.id
 expect((await call('/terms/'+source+'/roster/p',{version:1,number:'002',surname:'New',group:'4',year:4},'PATCH')).status).toBe(200)
 expect((await call('/terms/'+next+'/summary')).body.rows).toMatchObject([{number:'001',name:'A B'}])
})
