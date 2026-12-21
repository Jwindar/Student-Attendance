import {expect,it} from 'vitest'
import {fixture} from '../../core/tests/fixture'

it('test_public_scope',async()=>{
 const {db,call}=await fixture()
 await db.batch([
  db.prepare("INSERT INTO terms VALUES ('t','2026','First',1,'open',1),('other','2026','Second',0,'open',1)"),
  db.prepare("INSERT INTO people VALUES ('p','007','Lee','Jo','','Jo Lee',1),('q','008','Yu','Bo','','Bo Yu',1)"),
  db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES ('t','p',2,0,'Jo Lee'),('other','q',1,0,'Bo Yu')")
 ])
 const path='/terms/t/shares',issue='/terms/t/people/p/code'
 expect((await call(path)).body.shares).toEqual([])
 expect((await (await fixture('officer')).call(path)).status).toBe(403)
 const sheet=(await call(path,{mode:'sheet',payments:false})).body
 const lookup=(await call(path,{mode:'lookup',payments:true})).body
 expect((await call(issue,{})).status).toBe(422)
 const {code}=(await call(issue,{version:0})).body
 expect((await call(path)).body.codeVersions).toEqual({p:1})
 expect((await call(issue,{version:0})).status).toBe(409)
 await db.prepare("UPDATE terms SET active=0").run()
 await db.prepare("UPDATE terms SET active=1 WHERE id='other'").run()
 const person={name:'Jo Lee',group:'2',checks:[],fines:0}
 const result=(await call(sheet.url)).body
 expect(result).toEqual({term:'2026 · First',mode:'sheet',headers:[],rows:[person]})
 expect(result).toEqual((await call(path+'/preview?mode=sheet&payments=0')).body)
 expect((await call(sheet.url+'?term=other')).status).toBe(404)
 expect((await call(lookup.url)).body).toEqual({mode:'lookup',term:result.term})
 const find=(number:string,code:string)=>call(lookup.url+'/lookup',{number,code})
 const preview=(await call(path+'/preview?mode=lookup&payments=1')).body
 expect(preview).toEqual({mode:'lookup',term:result.term,headers:[],rows:[{...person,paid:0,due:0}]})
 expect((await find('007',code)).body).toEqual(preview)
 expect((await call('/terms/other/shares/'+sheet.id+'/rotate',{})).status).toBe(404)
 const invalid=await find('008',code)
 expect(invalid.status).toBe(404)
 expect(invalid).toEqual(await find('007','bad'))
 expect((await call(issue,{version:1})).status).toBe(200)
 expect((await find('007',code)).status).toBe(404)
 for(let n=0;n<6;n++)expect((await find('007','bad')).status).toBe(404)
 expect((await find('007','bad')).status).toBe(429)
 const replacement=(await call(path+'/'+sheet.id+'/rotate',{})).body
 expect((await call(sheet.url)).status).toBe(404)
 expect((await call(replacement.url)).body).toEqual(result)
 await call('/shares/'+replacement.id+'/revoke',{})
 expect((await call(replacement.url)).status).toBe(404)
 const audit=JSON.stringify(await db.prepare('SELECT * FROM changes').all())
 expect(audit).not.toContain(code)
 expect(audit).not.toContain(sheet.url.slice(3))
})

it('excludes carried obligations and payments from shared balances',async()=>{
 const {db,call}=await fixture()
 const previous=(await call('/terms',{year:'2026',semester:'1',active:true})).body.id
 await db.prepare("INSERT INTO people(id,number,surname,given,name) VALUES('p','001','A','B','A B')").run()
 await db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES(?,'p',3,1,'A B')").bind(previous).run()
 async function assess(t:string,title:string,amount:number){
  const settings={title,date:'2026-12-21',sessions:['AM'],mode:'flat',rates:{officer:{FLAT:amount}}}
  const day='/days/'+(await call('/terms/'+t+'/days',settings)).body.id
  await call(day+'/open',{version:1})
  const {token}=(await call(day+'/finalize/preview',{})).body
  expect((await call(day+'/finalize/confirm',{token})).status).toBe(200)
 }
 await assess(previous,'Private event',20000)
 const options={year:'2026',semester:'2',active:true,copy:true,promote:true,retainOfficers:true,carry:true,includeGraduates:true}
 const rollover='/terms/'+previous+'/rollover/'
 const {token}=(await call(rollover+'preview',options)).body
 const current=(await call(rollover+'confirm',{token})).body.id
 await assess(current,'Public event',35000)
 const ledger='/terms/'+current+'/people/p/receipts'
 const version=(await call(ledger)).body.version
 expect((await call(ledger,{version,amount:25000,reference:'001',collectedAt:'2026-12-21T01:30:00Z'})).status).toBe(200)
 const {url}=(await call('/terms/'+current+'/shares',{mode:'sheet',payments:true})).body
 const {headers,rows}=(await call(url)).body
 expect(headers).toHaveLength(2)
 expect(headers.join()).not.toContain('Private event')
 expect(rows).toEqual([{name:'A B',group:'officers',checks:['unchecked','unchecked'],fines:35000,paid:5000,due:30000}])
})
