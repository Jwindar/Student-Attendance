import {expect,it} from 'vitest'
import {fixture} from '../core/tests/fixture'

it('test_full_semester',async()=>{
 const {db,call,actor}=await fixture()
 async function ok(path:string,data?:unknown){
  const result=await call(path,data)
  expect(result.status,path+' '+result.body.error).toBe(200)
  return result.body
 }
 const root='/terms/'+(await ok('/terms',{year:'2026',semester:'1',active:true})).id
 const preview=await ok(root+'/roster/preview',{group:'1',year:1,text:'0017\tRivera\tAnna'})
 await ok(root+'/roster/confirm',{token:preview.token})
 const person=(await db.prepare('SELECT id FROM people').first('id'))
 const day='/days/'+(await ok(root+'/days',{title:'Assembly',date:'2026-12-21',sessions:['AM'],uniform:false})).id
 await ok(day+'/open',{version:1})
 async function finalize(){
  const {token}=await ok(day+'/finalize/preview',{})
  return ok(day+'/finalize/confirm',{token})
 }
 const posted=await finalize()
 const ledger=root+'/people/'+person+'/receipts'
 await ok(ledger,{version:(await ok(ledger)).version,amount:5000,reference:'001',collectedAt:'2026-12-21T01:30:00Z'})
 await ok(day+'/reopen',{version:posted.version,reason:'Correct sign-in'})
 const checkpoint=(await ok(root+'/groups/1/sheet')).days[0].checkpoints[0].id
 await ok(day+'/checks',{checks:[{person,checkpoint,value:'checked',version:0}]})
 await finalize()
 expect(await ok(ledger)).toMatchObject({credit:2500,due:0})
 const share=await ok(root+'/shares',{mode:'sheet',payments:false})
 await ok(share.url)
 await ok('/shares/'+share.id+'/revoke',{})
 expect((await call(share.url)).status).toBe(404)

 const rows:Record<string,any[]>={}
 let cursor='',revision=''
 do{
  const page=await ok('/backup',{cursor,revision})
  if(revision)expect(page.revision).toBe(revision)
  revision=page.revision
  cursor=page.next
  ;(rows[page.table]??=[]).push(...page.rows)
 }while(cursor)
 expect(rows.accounts).toEqual([{id:actor.id,login:'archived-'+actor.id,name:actor.name,role:'viewer',groups:'[]',permissions:'[]',active:0,version:1,salt:'',hash:''}])
 expect(rows.memberships[0]).not.toHaveProperty('group_id')
 expect(Object.keys(rows).filter(t=>/preview|sessions|shares|lookup|operations|chunks|choices|attempts/.test(t))).toEqual([])
 expect(rows.receipts[0].amount).toBe(5000)
 expect(rows.adjustments[0].amount).toBe(-2500)
 expect(rows.revisions.map(row=>row.revision_id)).toEqual((await db.prepare('SELECT revision_id FROM revisions ORDER BY rowid').all<{revision_id:string}>()).results.map(r=>r.revision_id))
})

it('checks access on every page and rejects a mixed snapshot',async()=>{
 const {call,db}=await fixture()
 const start={cursor:'',revision:''}
 for(const other of [await fixture('treasurer'),await fixture('admin',['1'])])
  expect((await other.call('/backup',start)).status).toBe(403)
 expect((await call('/backup',{cursor:'sessions',revision:'1'})).status).toBe(422)
 const {body}=await call('/backup',start)
 const next={cursor:body.next,revision:body.revision}
 await call('/terms',{year:'2026',semester:'1'})
 expect((await call('/backup',next)).status).toBe(409)
 await db.prepare('UPDATE sessions SET expires=0').run()
 expect((await call('/backup',next)).status).toBe(401)
})

it('resumes a long revision history without omissions or duplicates',async()=>{
 const {db,call}=await fixture()
 await db.prepare(`INSERT INTO revisions(revision_id,scope,seq,actor,request_key,digest,resource_id,version)
  SELECT key,'sheet',key+1,'staff',key,'sensitive','day',1 FROM json_each(?)`).bind(JSON.stringify(Array(501).fill(null))).run()
 const start=(await call('/backup',{cursor:'',revision:''})).body
 const page=async(cursor:string)=>(await call('/backup',{cursor,revision:start.revision})).body
 const first=await page(start.next)
 const second=await page(first.next)
 expect(first.table).toBe('revisions')
 expect(second.table).toBe('revisions')
 const rows=[...first.rows,...second.rows]
 expect(rows.map(row=>row.seq)).toEqual(Array.from({length:501},(_,i)=>i+1))
 expect(rows.every(row=>row.digest==='')).toBe(true)
})
