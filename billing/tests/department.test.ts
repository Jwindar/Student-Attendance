import {it,expect} from 'vitest'
import {fixture} from '../../core/tests/fixture'

it('posts one full 300-person event without duplicating officers or retry charges',async()=>{
 const {call,db}=await fixture()
 const term=(await call('/terms',{year:'2026',semester:'One'})).body.id
 const roster=JSON.stringify(Array.from({length:300},(_,i)=>[String(1000+i),i%4+1,i>=280?1:0]))
 await db.batch([
  db.prepare(`INSERT INTO people(id,number,surname,given,name)
   SELECT value->>0,value->>0,'Sample',value->>0,'Sample '||(value->>0) FROM json_each(?)`).bind(roster),
  db.prepare(`INSERT INTO memberships(term_id,person_id,year,officer,name)
   SELECT ?,value->>0,value->>1,value->>2,'Sample '||(value->>0) FROM json_each(?)`).bind(term,roster)
 ])
 const base='/terms/'+term
 const day=(await call(base+'/days',{title:'Assembly',date:'2026-12-21',sessions:['AM','PM'],uniform:true})).body.id
 const path='/days/'+day
 expect((await call(path+'/open',{version:1})).status).toBe(200)
 const {body}=await call(path+'/finalize/preview',{})
 expect(body.delta).toBe(280*20000+20*30000)
 const key=crypto.randomUUID()
 for(let i=0;i<2;i++) expect((await call(path+'/finalize/confirm',{token:body.token},'POST',key)).status).toBe(200)
 expect(await db.prepare('SELECT COUNT(*) n,SUM(total) amount FROM posted').first()).toMatchObject({n:1500,amount:body.delta})
 for(const [group,count] of [['1',70],['officers',20]] as const){
  const sheet=(await call(base+'/groups/'+group+'/sheet')).body
  expect(sheet.rows).toHaveLength(count)
  expect(sheet.rows[0].fines).toBe(group==='1'?20000:30000)
 }
})
