import { env } from 'cloudflare:test'
import { expect, test } from 'vitest'

test('test_atomic_revision', async () => {
  const { sql, record, guard, all } = await import('../services')
  const db = env.DB
  await db.exec('CREATE TABLE sample (v INTEGER)')
  const input = { actor:'staff', scope:'dept', key:'a', payload:{v:1},
    changes:[{kind:'sample',id:'row',before:null,after:{v:1}}], id:'row',version:1 }
  const insert = sql(db,'INSERT INTO sample VALUES (1)')
  await expect(record(db,input,()=>[insert,guard(db,'(SELECT v FROM sample)=?',2)]))
    .rejects.toMatchObject({status:409})
  for (const table of ['sample','revisions','changes'])
    expect(await all(db,'SELECT * FROM '+table)).toEqual([])
  const save = () => record(db,input,()=>[insert])
  const result = await save()
  expect(await save()).toEqual(result)
  expect(await save()).toEqual(result)
  await expect(record(db,{...input,payload:{v:2}},()=>[insert])).rejects.toMatchObject({status:409})
  for (const table of ['sample','revisions','changes'])
    expect(await all(db,'SELECT * FROM '+table)).toHaveLength(1)
})

test('one revision saves 1500 separately addressable changes in order',async()=>{
 const {record,all}=await import('../services')
 const changes=Array.from({length:1500},(_,i)=>({kind:'sample',id:String(i),before:null,after:{name:"O'Neil",v:i}}))
 const receipt=await record(env.DB,{actor:'batch',scope:'sheet',key:'day1',payload:'first',changes,id:'1',version:1},()=>[])
 const rows=await all<{ordinal:number,before_json:string,after_json:string}>(env.DB,'SELECT * FROM changes WHERE revision_id=? ORDER BY ordinal',receipt.revisionId)
 expect(rows).toHaveLength(1500)
 expect(rows[1499].before_json).toBe('null')
 expect(JSON.parse(rows[1499].after_json)).toEqual(changes[1499].after)
})
