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
