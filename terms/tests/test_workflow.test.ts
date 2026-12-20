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
 expect((await state('activate',6)).status).toBe(200)
 expect(await list()).toMatchObject([{id:a.body.id,active:true},{id:b.body.id,active:false}])
 expect((await (await fixture('viewer')).call('/terms',{year:'2026-2027',semester:'3',active:true})).status).toBe(403)
})
