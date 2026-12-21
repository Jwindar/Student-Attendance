import {it,expect} from 'vitest'
import {fixture} from '../../core/tests/fixture'
import {candidate_count} from '../names'
import {promoted} from '../services'

async function setup(){
 const ctx=await fixture()
 const term=(await ctx.call('/terms',{year:'2026',semester:'1'})).body.id
 const path='/terms/'+term+'/roster'
 const preview=async (group:string,text:string)=>(await ctx.call(path+'/preview',{text,group,year:group})).body
 const confirm=(token:string)=>ctx.call(path+'/confirm',{token})
 return {...ctx,term,path,preview,confirm}
}
it('test_distinct_people',async()=>{
 const {db,term,path,call,preview,confirm}=await setup()
 const name='\tReyes Jr.\tJosé\tA.'
 for(const [group,number] of [['1','0017'],['2','0018']]){
   const p=await preview(group,number+name)
   expect(p.errors).toEqual([])
   expect((await confirm(p.token)).status).toBe(200)
 }
 expect((await preview('2','0017'+name)).token).toBeNull()
 expect(await candidate_count(db,term,' JOSE\u0301  A. Reyes Jr. ')).toBe(2)
 expect(await candidate_count(db,term,'Reyes Jr., José A.')).toBe(2)
 expect(await candidate_count(db,term,'Jose A. Reyes Jr.')).toBe(0)
 const members=async(q='')=>(await call(path+q)).body.members
 const [person]=await members('?group=1')
 expect(person.number).toBe('0017')
 const move=()=>call(path+'/'+person.id,{group:'officers',year:1,version:person.version},'PATCH')
 expect((await move()).status).toBe(200)
 expect((await move()).status).toBe(409)
 expect(await members('?group=officers')).toHaveLength(1)
 expect(await members()).toHaveLength(2)
})
it('rejects malformed rows, restricted assignments, reused previews and competing enrollments',async()=>{
 const {path,preview,confirm}=await setup()
 const {call}=await fixture('admin',['1'])
 expect((await preview('1','1\t\tName\n2\tX\tY\n2\tX\tY')).errors.length).toBeGreaterThanOrEqual(2)
 const p=await preview('2','7\tDoe\tAda')
 const q=await preview('1','7\tDoe\tAda')
 expect((await call(path+'/confirm',{token:q.token})).status).toBe(403)
 expect((await confirm(p.token)).status).toBe(200)
 expect((await confirm(q.token)).status).toBe(409)
 expect((await call(path)).body.members).toEqual([])
 expect((await call(path+'?group=2')).status).toBe(403)
 expect((await call(path+'/preview',{group:'2',year:'2',text:'5\tA\tB'})).status).toBe(403)
})
it('replays after preview cleanup and compares names containing commas',async()=>{
 const {db,call,path,preview,term}=await setup()
 const {token}=await preview('1','0007\tCruz\tLuis, Jr.\tA.')
 const retry=()=>call(path+'/confirm',{token},'POST','original')
 const result=await retry()
 expect(result.status).toBe(200)
 await db.prepare('UPDATE roster_previews SET expires=0 WHERE token=?').bind(token).run()
 await preview('1','0008\tCruz\tLuis, Sr.')
 expect(await retry()).toEqual(result)
 expect(await candidate_count(db,term,'Luis, Jr. A. Cruz')).toBe(1)
 expect(await candidate_count(db,term,'Cruz, Luis, Jr. A.')).toBe(1)
 expect(await candidate_count(db,term,'Jr. A. Cruz, Luis')).toBe(0)
})
it('promotes eligible years only',()=>{
 const options={promote:true,retainOfficers:false}
 expect(promoted({year:3,officer:1},options)).toEqual({year:4,officer:0})
 expect(promoted({year:4,officer:1},options)).toEqual({year:4,officer:0})
 expect(promoted({year:4,officer:1},{...options,graduate:true})).toBeNull()
})
