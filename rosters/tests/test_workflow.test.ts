import {it,expect} from 'vitest'
import {fixture} from '../../core/tests/fixture'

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
})

it('allows admins to edit student details and blocks non-admins or duplicate IDs',async()=>{
 const {db,term,path,call,preview,confirm}=await setup()
 const p1=await preview('1','0017\tReyes\tJose\tA.')
 const p2=await preview('2','0018\tSantos\tMaria')
 expect((await confirm(p1.token)).status).toBe(200)
 expect((await confirm(p2.token)).status).toBe(200)
 const [student]=(await call(path+'?group=1')).body.members
 const officer=await fixture('officer',['1','officers'])
 await db.prepare('UPDATE accounts SET permissions=? WHERE id=?').bind(JSON.stringify([...officer.actor.permissions,'roster']),officer.actor.id).run()
 expect((await officer.call(path+'/'+student.id,{number:'0099',surname:'New',given:'Name',middle:'',group:'1',year:1,version:student.version},'PATCH')).status).toBe(403)
 expect((await officer.call(path+'/'+student.id,{group:'officers',year:1,version:student.version},'PATCH')).status).toBe(200)
 const moved=(await call(path+'?group=officers')).body.members[0]
 expect((await call(path+'/'+student.id,{number:'0018',surname:'Reyes',given:'Jose',middle:'A.',group:'officers',year:1,version:moved.version},'PATCH')).status).toBe(409)
 expect((await call(path+'/'+student.id,{number:'0017',surname:'   ',given:'Jose',middle:'',group:'officers',year:1,version:moved.version},'PATCH')).status).toBe(422)
 expect((await call(path+'/'+student.id,{number:'0017',surname:'Reyes',given:'Jose',middle:'',group:'officers',year:1,version:99},'PATCH')).status).toBe(409)
 const edited=await call(path+'/'+student.id,{number:'0027',surname:'Reyes Jr.',given:'José',middle:'B.',group:'officers',year:3,version:moved.version},'PATCH')
 expect(edited.status).toBe(200)
 expect(await call(path+'?group=officers')).toMatchObject({status:200,body:{members:[{id:student.id,number:'0027',surname:'Reyes Jr.',given:'José',middle:'B.',name:'Reyes Jr., José B.',group:'officers',year:3,version:moved.version+1}]}})
 expect(await db.prepare('SELECT number,name FROM people WHERE id=?').bind(student.id).first()).toEqual({number:'0027',name:'Reyes Jr., José B.'})
})

it('allows admins to remove roster students without posted fines or receipts and cleans up orphaned people',async()=>{
 const {db,term,path,call,preview,confirm}=await setup()
 const p=await preview('1','0017\tReyes\tJose')
 expect((await confirm(p.token)).status).toBe(200)
 const [student]=(await call(path+'?group=1')).body.members
 const dayRes=await call('/terms/'+term+'/days',{title:'Meeting',date:'2026-12-21',sessions:['AM'],mode:'flat',rates:{student:{FLAT:10000}}})
 expect(dayRes.status).toBe(200)
 const dayId=dayRes.body.id
 const checkpoint=await db.prepare('SELECT id FROM checkpoints WHERE day_id=? LIMIT 1').bind(dayId).first<string>('id')
 expect((await call('/days/'+dayId+'/checks',{checks:[{person:student.id,checkpoint,value:'checked',version:0}]})).status).toBe(200)
 await db.prepare("INSERT INTO lookup_codes(term_id,person_id,digest,version) VALUES(?,?,'code',1)").bind(term,student.id).run()
 const officer=await fixture('officer',['1'])
 await db.prepare('UPDATE accounts SET permissions=? WHERE id=?').bind(JSON.stringify([...officer.actor.permissions,'roster']),officer.actor.id).run()
 expect((await officer.call(path+'/'+student.id,{version:student.version,reason:'No'},'DELETE')).status).toBe(403)
 expect((await call(path+'/'+student.id,{version:student.version,reason:'   '},'DELETE')).status).toBe(422)
 expect((await call(path+'/'+student.id,{version:99,reason:'Mistake'},'DELETE')).status).toBe(409)
 const del=()=>call(path+'/'+student.id,{version:student.version,reason:'Added by mistake'},'DELETE','rm-student-key')
 const result=await del()
 expect(result.status).toBe(200)
 expect(await del()).toEqual(result)
 expect((await call(path+'/'+student.id,{version:student.version,reason:'Again'},'DELETE')).status).toBe(404)
 expect(await db.prepare('PRAGMA foreign_key_check').first()).toBeNull()
 expect(await db.prepare('SELECT count(*) n FROM memberships WHERE term_id=? AND person_id=?').bind(term,student.id).first('n')).toBe(0)
 expect(await db.prepare('SELECT count(*) n FROM eligibility WHERE term_id=? AND person_id=?').bind(term,student.id).first('n')).toBe(0)
 expect(await db.prepare('SELECT count(*) n FROM cells WHERE day_id=?').bind(dayId).first('n')).toBe(0)
 expect(await db.prepare('SELECT count(*) n FROM lookup_codes WHERE term_id=? AND person_id=?').bind(term,student.id).first('n')).toBe(0)
 expect(await db.prepare('SELECT count(*) n FROM people WHERE id=?').bind(student.id).first('n')).toBe(0)
 const readd=await preview('1','0017\tOther\tStudent')
 expect(readd.errors).toEqual([])
 expect((await confirm(readd.token)).status).toBe(200)
})

it('preserves shared person records across semesters and blocks removal when fines exist or term is locked',async()=>{
 const {db,term:term1,path:path1,call,preview:preview1,confirm:confirm1}=await setup()
 const term2=(await call('/terms',{year:'2026',semester:'2',active:true})).body.id
 const path2='/terms/'+term2+'/roster'
 const p1=await preview1('1','0030\tCruz\tAna')
 expect((await confirm1(p1.token)).status).toBe(200)
 const p2=(await call(path2+'/preview',{text:'0030\tCruz\tAna',group:'1',year:'1'})).body
 expect((await call(path2+'/confirm',{token:p2.token})).status).toBe(200)
 const p3=(await call(path2+'/preview',{text:'0031\tLim\tBen',group:'1',year:'1'})).body
 expect((await call(path2+'/confirm',{token:p3.token})).status).toBe(200)
 const s1=(await call(path1+'?group=1')).body.members[0]
 expect((await call(path1+'/'+s1.id,{version:s1.version,reason:'Moved term'},'DELETE')).status).toBe(200)
 expect(await db.prepare('SELECT count(*) n FROM people WHERE id=?').bind(s1.id).first('n')).toBe(1)
 expect(await db.prepare('SELECT count(*) n FROM memberships WHERE term_id=? AND person_id=?').bind(term2,s1.id).first('n')).toBe(1)
 const dayId=(await call('/terms/'+term2+'/days',{title:'Fine Day',date:'2026-12-22',sessions:['AM'],mode:'flat',rates:{student:{FLAT:10000}}})).body.id
 const fin=(await call('/days/'+dayId+'/finalize/preview',{})).body
 expect((await call('/days/'+dayId+'/finalize/confirm',{token:fin.token})).status).toBe(200)
 const s2=(await call(path2+'?group=1')).body.members.find((m:any)=>m.id===s1.id)
 expect((await call(path2+'/'+s2.id,{version:s2.version,reason:'Has fine'},'DELETE')).status).toBe(409)
 expect((await call('/terms/'+term2+'/state',{action:'lock',version:1})).status).toBe(200)
 const ben=(await call(path2+'?group=1')).body.members.find((m:any)=>m.number==='0031')
 expect((await call(path2+'/'+ben.id,{version:ben.version,reason:'Locked term'},'DELETE')).status).toBe(409)
})

it('keeps locked semester identity fields intact after a new semester correction',async()=>{
 const {term,path,call,preview,confirm}=await setup()
 await confirm((await preview('1','001\tFirst\tAlex')).token)
 const [student]=(await call(path+'?group=1')).body.members
 const roll='/terms/'+term+'/rollover/'
 const {token}=(await call(roll+'preview',{year:'2026',semester:'2',copy:true})).body
 const dest='/terms/'+(await call(roll+'confirm',{token})).body.id
 const source='/terms/'+term
 const {url}=(await call(source+'/shares',{mode:'lookup',payments:false})).body
 expect((await call('/terms/'+term+'/state',{action:'lock',version:1})).status).toBe(200)
 expect((await call(dest+'/roster/'+student.id,{version:1,group:'1',year:1,number:'007',surname:'Other',given:'Ben',middle:'J.'},'PATCH')).status).toBe(200)
 expect((await call(dest+'/roster')).body.members[0]).toMatchObject({number:'007',surname:'Other'})
 expect((await call(path)).body.members).toEqual([student])
 for(const route of ['/groups/1/sheet','/summary'])
   expect((await call(source+route)).body.rows).toMatchObject([{name:'First, Alex',number:'001'}])
 expect((await call(url+'/lookup',{number:'001',surname:'First'})).body.rows).toMatchObject([{name:'First, Alex'}])
 expect((await call(source+'/state',{action:'unlock',version:2,reason:'Correction'})).status).toBe(200)
 expect((await preview('1','001\tFirst\tAlex')).errors).toMatchObject([{error:'Duplicate ID'}])
})

it('rejects rollover when one student replaces another after preview',async()=>{
 const {term,path,call,preview,confirm}=await setup()
 await confirm((await preview('1','001\tFirst\tAlex')).token)
 const [student]=(await call(path)).body.members
 const roll='/terms/'+term+'/rollover/'
 const {token}=(await call(roll+'preview',{year:'2026',semester:'2',copy:true})).body
 expect((await call(path+'/'+student.id,{version:1,reason:'Mistake'},'DELETE')).status).toBe(200)
 expect((await confirm((await preview('1','002\tSecond\tTara')).token)).status).toBe(200)
 expect((await call(roll+'confirm',{token})).status).toBe(409)
})
