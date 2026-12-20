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
