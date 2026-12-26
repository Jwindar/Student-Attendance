import {expect,it} from 'vitest'
import {fixture} from '../../core/tests/fixture'

it('test_public_scope',async()=>{
 const {db,call}=await fixture()
 await db.batch([
  db.prepare("INSERT INTO terms VALUES ('t','2026','First',1,'open',1),('other','2026','Second',0,'open',1)"),
  db.prepare("INSERT INTO people VALUES ('p','007','Lee','Jo','','Jo Lee',1),('q','008','Yu','Bo','','Bo Yu',1)"),
  db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES ('t','p',2,0,'Jo Lee'),('other','q',1,0,'Bo Yu')")
 ])
 const path='/terms/t/shares'
 expect((await call(path)).body.shares).toEqual([])
 expect((await (await fixture('officer')).call(path)).status).toBe(403)
 const sheet=(await call(path,{mode:'sheet',payments:false})).body
 const lookup=(await call(path,{mode:'lookup',payments:true})).body
 expect((await call(path)).body).toEqual({shares:expect.arrayContaining([
  expect.objectContaining({id:sheet.id,mode:'sheet',url:sheet.url}),
  expect.objectContaining({id:lookup.id,mode:'lookup',url:lookup.url})
 ])})
 expect((await call('/terms/t/people/p/code',{version:0})).status).toBe(404)
 await db.prepare("UPDATE terms SET active=0").run()
 await db.prepare("UPDATE terms SET active=1 WHERE id='other'").run()
 const person={name:'Jo Lee',group:'2',checks:[],fines:0}
 const result=(await call(sheet.url)).body
 expect(result).toEqual({term:'2026 · First',mode:'sheet',headers:[],rows:[person]})
 expect(result).toEqual((await call(path+'/preview?mode=sheet&payments=0')).body)
 expect((await call(sheet.url+'?term=other')).status).toBe(404)
 expect((await call(lookup.url)).body).toEqual({mode:'lookup',term:result.term})
 const find=(number:string,surname:string)=>call(lookup.url+'/lookup',{number,surname})
 const preview=(await call(path+'/preview?mode=lookup&payments=1')).body
 expect(preview).toEqual({mode:'lookup',term:result.term,headers:[],rows:[{...person,paid:0,due:0}],absences:[],appeals:[]})
 expect((await find('007','Lee')).body).toEqual(preview)
 expect((await find('007',' lee ')).body).toEqual(preview)
 expect((await call('/terms/other/shares/'+sheet.id+'/rotate',{})).status).toBe(404)
 expect((await find('007','Wrong')).status).toBe(404)
 expect((await find('008','Yu')).status).toBe(404)
 for(let n=0;n<10;n++)expect((await find('bad','Nope')).status).toBe(404)
 expect((await find('bad','Nope')).status).toBe(429)
 expect((await find('007','Lee')).status).toBe(200)
 const replacement=(await call(path+'/'+sheet.id+'/rotate',{})).body
 expect((await call(sheet.url)).status).toBe(404)
 expect((await call(replacement.url)).body).toEqual(result)
 await call('/shares/'+replacement.id+'/revoke',{})
 expect((await call(replacement.url)).status).toBe(404)
 expect((await db.prepare('SELECT token FROM shares WHERE active=0').all()).results.every((r:any)=>r.token===null)).toBe(true)
 const audit=JSON.stringify(await db.prepare('SELECT * FROM changes').all())
 expect(audit).not.toContain(sheet.url.slice(3))
 expect(audit).not.toContain(lookup.url.slice(3))
})

it('excludes carried obligations and payments from shared balances',async()=>{
 const {db,call}=await fixture()
 const previous=(await call('/terms',{year:'2026',semester:'1',active:true})).body.id
 await db.prepare("INSERT INTO people(id,number,surname,given,name) VALUES('p','001','A','B','A B')").run()
 await db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES(?,'p',3,1,'A B')").bind(previous).run()
 async function assess(t:string,title:string,amount:number){
  const settings={title,date:'2026-12-21',sessions:['AM'],mode:'flat',rates:{officer:{FLAT:amount}}}
  const day='/days/'+(await call('/terms/'+t+'/days',settings)).body.id
  const {token}=(await call(day+'/finalize/preview',{})).body
  expect((await call(day+'/finalize/confirm',{token})).status).toBe(200)
 }
 await assess(previous,'Private event',20000)
 const options={year:'2026',semester:'2',active:true,copy:true,promote:true,retainOfficers:true,carry:true,includeGraduates:true}
 const rollover='/terms/'+previous+'/rollover/'
 const {token}=(await call(rollover+'preview',options)).body
 const current=(await call(rollover+'confirm',{token})).body.id
 const oldLink=(await call('/terms/'+previous+'/shares',{mode:'sheet',payments:true})).body.url
 const transferred={name:'A B',group:'officers',checks:['unchecked','unchecked'],fines:20000,paid:0,due:0}
 expect((await call(oldLink)).body.rows).toEqual([transferred])
 await assess(current,'Public event',35000)
 const ledger='/terms/'+current+'/people/p/receipts'
 const version=(await call(ledger)).body.version
 expect((await call(ledger,{version,amount:25000,reference:'001',collectedAt:'2026-12-21T01:30:00Z'})).status).toBe(200)
 expect((await call(oldLink)).body.rows).toEqual([transferred])
 const {url}=(await call('/terms/'+current+'/shares',{mode:'sheet',payments:true})).body
 const {headers,rows}=(await call(url)).body
 expect(headers).toHaveLength(2)
 expect(headers.join()).not.toContain('Private event')
 expect(rows).toEqual([{name:'A B',group:'officers',checks:['unchecked','unchecked'],fines:35000,paid:5000,due:30000}])
})

it('hides unreviewed and reopened events from the shared portal until finalized',async()=>{
 const {db,call}=await fixture()
 const t=(await call('/terms',{year:'2026',semester:'1',active:true})).body.id
 await db.prepare("INSERT INTO people(id,number,surname,given,name) VALUES('p','001','Santos','Ana','Santos, Ana')").run()
 await db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES(?,'p',1,0,'Santos, Ana')").bind(t).run()
 const path='/terms/'+t+'/shares'
 const sheet=(await call(path,{mode:'sheet',payments:false})).body
 const lookup=(await call(path,{mode:'lookup',payments:false})).body
 const dayId=(await call('/terms/'+t+'/days',{title:'Assembly',date:'2026-12-21',sessions:['AM'],mode:'flat',rates:{student:{FLAT:10000}}})).body.id
 const day='/days/'+dayId
 const empty={name:'Santos, Ana',group:'1',checks:[],fines:0}
 expect((await call(sheet.url)).body).toEqual({term:'2026 · 1',mode:'sheet',headers:[],rows:[empty]})
 expect((await call(lookup.url+'/lookup',{number:'001',surname:'Santos'})).body).toEqual({term:'2026 · 1',mode:'lookup',headers:[],rows:[empty],absences:[],appeals:[]})
 expect((await call(path+'/preview?mode=sheet&payments=0')).body).toEqual({term:'2026 · 1',mode:'sheet',headers:[],rows:[empty]})
 const fin=(await call(day+'/finalize/preview',{})).body
 const confirmed=await call(day+'/finalize/confirm',{token:fin.token})
 expect(confirmed.status).toBe(200)
 const shown=(await call(sheet.url)).body
 expect(shown.headers).toHaveLength(2)
 expect(shown.rows).toEqual([{name:'Santos, Ana',group:'1',checks:['unchecked','unchecked'],fines:10000}])
 expect((await call(lookup.url+'/lookup',{number:'001',surname:'Santos'})).body.rows).toEqual(shown.rows)
 expect((await call(day+'/reopen',{version:confirmed.body.version,reason:'Recheck'})).status).toBe(200)
 expect((await call(sheet.url)).body.headers).toEqual([])
 expect((await call(sheet.url)).body.rows).toEqual([empty])
 expect((await call(lookup.url+'/lookup',{number:'001',surname:'Santos'})).body).toEqual({term:'2026 · 1',mode:'lookup',headers:[],rows:[empty],absences:[],appeals:[]})
})

it('calculates student, officer, and uniform fines accurately on admin and shared views',async()=>{
 const {db,call}=await fixture()
 const t=(await call('/terms',{year:'2026',semester:'1',active:true})).body.id
 await db.batch([
  db.prepare("INSERT INTO people(id,number,surname,given,name) VALUES('s1','101','Cruz','Ana','Cruz, Ana'),('s2','102','Diaz','Ben','Diaz, Ben'),('o1','201','Lim','Cal','Lim, Cal'),('o2','202','Tan','Dee','Tan, Dee')"),
  db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES (?,'s1',1,0,'Cruz, Ana'),(?,'s2',1,0,'Diaz, Ben'),(?,'o1',2,1,'Lim, Cal'),(?,'o2',2,1,'Tan, Dee')").bind(t,t,t,t)
 ])
 const dayId=(await call('/terms/'+t+'/days',{title:'Uniform Day',date:'2026-12-21',sessions:['AM','PM'],uniform:true,mode:'check'})).body.id
 const day='/days/'+dayId
 const cps=(await db.prepare('SELECT id,kind FROM checkpoints WHERE day_id=?').bind(dayId).all<{id:string,kind:string}>()).results
 const cp=(kind:string)=>cps.find(c=>c.kind===kind)!.id
 expect((await call(day+'/checks',{checks:[
  {person:'s1',checkpoint:cp('AM_IN'),value:'checked',version:0},
  {person:'o1',checkpoint:cp('AM_IN'),value:'checked',version:0},
  {person:'o1',checkpoint:cp('UNIFORM'),value:'checked',version:0}
 ]})).status).toBe(200)
 const fin=(await call(day+'/finalize/preview',{})).body
 expect((await call(day+'/finalize/confirm',{token:fin.token})).status).toBe(200)
 const g1=(await call('/terms/'+t+'/groups/1/sheet')).body.rows
 const go=(await call('/terms/'+t+'/groups/officers/sheet')).body.rows
 expect(g1.map((r:any)=>[r.id,r.fines])).toEqual([['s1',17500],['s2',20000]])
 expect(go.map((r:any)=>[r.id,r.fines])).toEqual([['o1',15000],['o2',30000]])
 const sharePath='/terms/'+t+'/shares'
 const sheetShare=(await call(sharePath,{mode:'sheet',payments:false})).body
 const lookupShare=(await call(sharePath,{mode:'lookup',payments:false})).body
 const shared=(await call(sheetShare.url)).body
 expect(shared.headers.some((h:string)=>h.endsWith(' · UNIFORM'))).toBe(true)
 const expectedRows=[
  {name:'Cruz, Ana',group:'1',checks:['checked','unchecked','unchecked','unchecked','unchecked'],fines:17500},
  {name:'Diaz, Ben',group:'1',checks:['unchecked','unchecked','unchecked','unchecked','unchecked'],fines:20000},
  {name:'Lim, Cal',group:'officers',checks:['checked','unchecked','unchecked','unchecked','checked'],fines:15000},
  {name:'Tan, Dee',group:'officers',checks:['unchecked','unchecked','unchecked','unchecked','unchecked'],fines:30000}
 ]
 expect(shared.rows).toEqual(expectedRows)
 expect(shared.absences).toBeUndefined()
 const lim=(await call(lookupShare.url+'/lookup',{number:'201',surname:'Lim'})).body
 expect(lim.rows).toEqual([expectedRows[2]])
 expect(lim.absences).toEqual([expect.objectContaining({dayId,date:'2026-12-21',title:'Uniform Day',missed:['AM_OUT','PM_IN','PM_OUT'],fee:15000,appealOpen:true,appealPending:false})])
 expect(lim.appeals).toEqual([])
 const cruz=(await call(lookupShare.url+'/lookup',{number:'101',surname:'Cruz'})).body
 expect(cruz.absences).toEqual([expect.objectContaining({dayId,date:'2026-12-21',title:'Uniform Day',missed:['AM_OUT','PM_IN','PM_OUT','UNIFORM'],fee:17500,appealOpen:true,appealPending:false})])
 expect(cruz.appeals).toEqual([])
})

it('serves short /lookup route for the active semester only and stops when deactivated',async()=>{
 const {db,call}=await fixture()
 await db.batch([
  db.prepare("INSERT INTO terms VALUES ('old','2026','First',0,'open',1),('cur','2026','Second',1,'open',1)"),
  db.prepare("INSERT INTO people VALUES ('p1','001','Santos','Ana','','Santos, Ana',1),('p2','002','Reyes','Ben','','Reyes, Ben',1)"),
  db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES ('old','p1',1,0,'Santos, Ana'),('cur','p2',2,0,'Reyes, Ben')")
 ])
 // Active lookup on an inactive semester does not leak through /lookup when an active term exists
 await call('/terms/old/shares',{mode:'lookup',payments:false})
 expect((await call('/lookup')).status).toBe(404)
 expect((await call('/lookup',{number:'001',surname:'Santos'})).status).toBe(404)
 // Activating lookup on the active semester enables GET and POST /lookup
 const cur=(await call('/terms/cur/shares',{mode:'lookup',payments:true})).body
 expect((await call('/lookup')).body).toEqual({mode:'lookup',term:'2026 · Second'})
 expect((await call('/lookup',{number:'002',surname:'Wrong'})).status).toBe(404)
 expect((await call('/lookup',{number:'001',surname:'Santos'})).status).toBe(404)
 expect((await call('/lookup',{number:'002',surname:'reyes'})).body.rows).toEqual([
  {name:'Reyes, Ben',group:'2',checks:[],fines:0,paid:0,due:0}
 ])
 // Revoking stops /lookup immediately without falling back to the inactive term
 expect((await call('/terms/cur/shares/'+cur.id+'/revoke',{})).status).toBe(200)
 expect((await call('/lookup')).status).toBe(404)
 expect((await call('/lookup',{number:'002',surname:'Reyes'})).status).toBe(404)
})
