import { env } from 'cloudflare:test'
import { expect,test } from 'vitest'
import { all,digest,guard,publish,record,stage } from '../services'

test('resumes a private staged operation and publishes the complete manifest once',async()=>{
  const db=env.DB
  const op={actor:'staff',scope:'term',op:crypto.randomUUID(),manifest:await Promise.all([1,2].map(digest))}
  await db.exec('CREATE TABLE versions (v INTEGER)')
  await db.exec('INSERT INTO versions VALUES(1)')
  const save=(expected=1)=>record(db,{...op,id:op.op,key:'publish',payload:{op,expected},version:expected+1,changes:[]},
    r=>publish(db,op,r,guard(db,'(SELECT v FROM versions)=?',expected)))
  await stage(db,op,0,1)
  await expect(save()).rejects.toMatchObject({status:409})
  expect(await all(db,'SELECT * FROM published_chunks')).toEqual([])
  await stage(db,op,0,1)
  await expect(stage(db,op,1,3)).rejects.toMatchObject({status:422})
  await stage(db,op,1,2)
  await expect(save(0)).rejects.toMatchObject({status:409})
  expect(await all(db,'SELECT * FROM published_chunks')).toEqual([])
  expect(await all(db,'SELECT * FROM revisions WHERE scope=?',op.scope)).toEqual([])
  const receipt=await save()
  expect(await save()).toEqual(receipt)
  expect(await all(db,'SELECT data FROM published_chunks ORDER BY part')).toEqual([{data:'1'},{data:'2'}])
})

test('audit persists only explicitly projected fields at every level',async()=>{
  const db=env.DB
  const data={version:1,code:'secret',private_code:'secret',lookup_code:'secret',raw_import:'secret',
    settings:{name:'Example',password:'secret',other:'secret',code:'secret'}}
  const saved=await record(db,{actor:'staff',scope:'audit',key:'audit',payload:data,id:'id',version:1,
    changes:[{kind:'test',id:'id',before:data,after:data}]},()=>[])
  const rows=await all<{before_json:string,after_json:string}>(db,'SELECT * FROM changes WHERE revision_id=?',saved.revisionId)
  expect(JSON.stringify(rows)).not.toContain('secret')
  expect(JSON.parse(rows[0].after_json)).toEqual({version:1,settings:{name:'Example'}})
})
