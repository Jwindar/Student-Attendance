import { env } from 'cloudflare:test'
import { expect,test } from 'vitest'
import { all,digest,publish,record,stage } from '../services'

test('resumes a private staged operation and publishes the complete manifest once',async()=>{
  const db=env.DB
  const op={actor:'staff',scope:'term',op:crypto.randomUUID(),manifest:await Promise.all([1,2].map(digest))}
  const save=()=>record(db,{...op,id:op.op,key:'publish',payload:op,version:1,changes:[]},r=>publish(db,op,r))
  await stage(db,op,0,1)
  await expect(save()).rejects.toMatchObject({status:409})
  expect(await all(db,'SELECT * FROM published_chunks')).toEqual([])
  await stage(db,op,0,1)
  await expect(stage(db,op,1,3)).rejects.toMatchObject({status:422})
  await stage(db,op,1,2)
  const receipt=await save()
  expect(await save()).toEqual(receipt)
  expect(await all(db,'SELECT data FROM published_chunks ORDER BY part')).toEqual([{data:'1'},{data:'2'}])
})
