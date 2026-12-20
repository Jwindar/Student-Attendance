import type {Env} from '../core/models'
import {all,error,first,guard,record,replay,sql} from '../core/services'
import {accessGuard,authorize,csrf,user} from '../accounts/services'
import {term,writable,writeGuard} from '../terms/services'
import type {Enrollment,Member} from './models'
import {assignment,preview} from './services'

const members=`SELECT p.id,p.number,m.name,p.surname,p.given,p.middle,m.year,m.group_id AS "group",m.version
 FROM memberships m JOIN people p ON p.id=m.person_id WHERE m.term_id=?`

export async function roster(req:Request,env:Env,path:string){
 csrf(req)
 const actor=await user(req,env),db=env.DB
 const [, ,termId,,target]=path.split('/')
 authorize(actor,'read')
 if(req.method==='GET'&&!target){
   const group=new URL(req.url).searchParams.get('group')||undefined
   authorize(actor,'read',group)
   await term(db,termId)
   const allowed=group?[group]:actor.groups
   const filter=allowed.length?' AND m.group_id IN (SELECT value FROM json_each(?))':''
   return {members:await all<Member>(db,members+filter+' ORDER BY m.name,p.number',termId,
     ...(allowed.length?[JSON.stringify(allowed)]:[]))}
 }
 authorize(actor,'roster')
 const input=await req.json<Record<string,unknown>>()
 if(!input||typeof input!=='object'||Array.isArray(input)) error(422,'Invalid roster request')
 const info={actor:actor.id,scope:termId,key:req.headers.get('Idempotency-Key')??'',payload:{path,input}}
 const checks=[accessGuard(db,actor),writeGuard(db,termId)]
 if(req.method==='POST' && target==='preview'){
   const {group,year}=assignment(input.group,input.year)
   authorize(actor,'roster',group)
   await writable(db,termId)
   return preview(db,actor.id,termId,group,year,input.text)
 }
 if(req.method==='POST' && target==='confirm'){
   if(typeof input.token!=='string') error(422,'Preview required')
   const token=input.token
   const p=await first<{group_id:string,year:number,data:string}>(db,
     'SELECT group_id,year,data FROM roster_previews WHERE token=? AND actor=? AND term_id=?',token,actor.id,termId)
   if(!p) error(403,'Invalid preview')
   authorize(actor,'roster',p.group_id)
   const saved=await replay(db,info)
   if(saved) return saved
   const rows=JSON.parse(p.data) as Enrollment[]
   const after=rows.map(row=>({personId:row.id,studentNumber:row.number,name:row.name,group:p.group_id,year:p.year,version:1}))
   const source=' FROM roster_previews r,json_each(r.data) j WHERE r.token=?'
   return record(db,{...info,id:termId,version:1,changes:[{kind:'enroll',id:termId,before:null,after}]},()=>[
     ...checks,
     guard(db,'EXISTS(SELECT 1 FROM roster_previews WHERE token=? AND used=0 AND expires>?)',token,Date.now()),
     guard(db,`NOT EXISTS(SELECT 1 `+source+` AND j.value->>'known'=1 AND NOT EXISTS(
       SELECT 1 FROM people WHERE id=j.value->>'id' AND number=j.value->>'number' AND name=j.value->>'name'))`,token),
     sql(db,`INSERT INTO people(id,number,surname,given,middle,name)
       SELECT j.value->>'id',j.value->>'number',j.value->>'surname',j.value->>'given',j.value->>'middle',j.value->>'name'`
       +source+" AND j.value->>'known'=0",token),
     sql(db,`INSERT INTO memberships(term_id,person_id,year,officer,name)
       SELECT r.term_id,j.value->>'id',r.year,r.group_id='officers',j.value->>'name'`+source,token),
     sql(db,"UPDATE roster_previews SET used=1,data='[]' WHERE token=?",token)
   ])
 }
 if(req.method==='PATCH'&&target){
   const {group,year,officer}=assignment(input.group,input.year)
   authorize(actor,'roster',group)
   const before=await first<Member>(db,members+' AND p.id=?',termId,target)
   if(!before) error(404,'Unknown membership')
   authorize(actor,'roster',before.group)
   const saved=await replay(db,info)
   if(saved) return saved
   if(before.version!==input.version) error(409,'Membership changed')
   const version=before.version+1
   const after={...before,version,group,year}
   return record(db,{...info,id:target,version,changes:[{kind:'membership',id:target,before,after}]},()=>[
     ...checks,guard(db,'EXISTS(SELECT 1 FROM memberships WHERE term_id=? AND person_id=? AND version=?)',termId,target,before.version),
     sql(db,'UPDATE memberships SET year=?,officer=?,version=? WHERE term_id=? AND person_id=?',year,officer,version,termId,target)
   ])
 }
 error(404,'Unknown route')
}
