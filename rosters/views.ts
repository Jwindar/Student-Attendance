import type {Env} from '../core/models'
import {all,error,first,guard,record,replay,sql} from '../core/services'
import {accessGuard,admin,authorize,user} from '../accounts/services'
import {term,writable,writeGuard} from '../terms/services'
import type {Enrollment,Member} from './models'
import {assignment,display,preview} from './services'
import {clean} from './names'

const members=`SELECT m.person_id id,m.number,m.name,m.surname,m.given,m.middle,m.year,m.group_id AS "group",m.version
 FROM memberships m WHERE m.term_id=?`

export async function roster(req:Request,env:Env,path:string){
 const actor=await user(req,env),db=env.DB
 const [, ,termId,,target]=path.split('/')
 authorize(actor,'read')
 if(req.method==='GET'&&!target){
   const group=new URL(req.url).searchParams.get('group')||undefined
   authorize(actor,'read',group)
   await term(db,termId)
   const allowed=group?[group]:actor.groups
   const filter=allowed.length?' AND m.group_id IN (SELECT value FROM json_each(?))':''
   return {members:await all<Member>(db,members+filter+' ORDER BY m.name,m.number',termId,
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
   const editIdentity=input.number!==undefined||input.surname!==undefined||input.given!==undefined||input.middle!==undefined
   if(editIdentity) admin(actor)
   const {group,year,officer}=assignment(input.group,input.year)
   authorize(actor,'roster',group)
   const saved=await replay(db,info)
   if(saved) return saved
   await writable(db,termId)
   const before=await first<Member>(db,members+' AND m.person_id=?',termId,target)
   if(!before) error(404,'Unknown membership')
   authorize(actor,'roster',before.group)
   if(before.version!==input.version) error(409,'Membership changed')
   let number=before.number,surname=before.surname,given=before.given,middle=before.middle,name=before.name
   if(editIdentity){
     const read=(field:'number'|'surname'|'given'|'middle')=>{
       const val=input[field]
       if(val===undefined) return before[field]
       if(typeof val!=='string') error(422,'Invalid '+field)
       return clean(val)
     }
     number=read('number')
     surname=read('surname')
     given=read('given')
     middle=read('middle')
     if(!number||!surname||!given) error(422,'ID, surname and given names are required')
     if([number,surname,given,middle].some(s=>s.length>128)) error(422,'Field exceeds 128 characters')
     name=display(surname,given,middle)
     if(number!==before.number && await first(db,'SELECT 1 FROM people WHERE number=? AND id<>?',number,target))
       error(409,'ID already in use')
   }
   const version=before.version+1
   const after={...before,number,surname,given,middle,name,version,group,year}
   return record(db,{...info,id:target,version,changes:[{kind:'membership',id:target,
     before:{...before,studentNumber:before.number},after:{...after,studentNumber:after.number}}]},()=>[
     ...checks,guard(db,'EXISTS(SELECT 1 FROM memberships WHERE term_id=? AND person_id=? AND version=?)',termId,target,before.version),
     ...(editIdentity?[
       guard(db,'NOT EXISTS(SELECT 1 FROM people WHERE number=? AND id<>?)',number,target),
       sql(db,'UPDATE people SET number=?,surname=?,given=?,middle=?,name=?,version=version+1 WHERE id=?',number,surname,given,middle,name,target)
     ]:[]),
     sql(db,'UPDATE memberships SET year=?,officer=?,name=?,number=?,surname=?,given=?,middle=?,version=? WHERE term_id=? AND person_id=?',year,officer,name,number,surname,given,middle,version,termId,target)
   ])
 }
 if(req.method==='DELETE'&&target){
   admin(actor)
   const saved=await replay(db,info)
   if(saved) return saved
   await writable(db,termId)
   const before=await first<Member>(db,members+' AND m.person_id=?',termId,target)
   if(!before) error(404,'Unknown membership')
   authorize(actor,'roster',before.group)
   if(before.version!==input.version) error(409,'Membership changed')
   const reason=typeof input.reason==='string'?input.reason.trim():''
   if(!reason) error(422,'Provide a reason')
   if(reason.length>500) error(422,'Reason too long')
   const financial=await first(db,`SELECT 1 FROM obligations WHERE (term_id=? OR collection_term_id=?) AND person_id=?
     UNION ALL SELECT 1 FROM receipts WHERE term_id=? AND person_id=? LIMIT 1`,
     termId,termId,target,termId,target)
   if(financial) error(409,'Cannot remove a student with posted fines or payment receipts in this semester')
   return record(db,{...info,id:target,version:before.version+1,changes:[{kind:'membership',id:target,
     before:{...before,studentNumber:before.number},after:{action:'delete',reason,termId}}]},revision=>[
     ...checks,
     guard(db,'EXISTS(SELECT 1 FROM memberships WHERE term_id=? AND person_id=? AND version=?)',termId,target,before.version),
     guard(db,'NOT EXISTS(SELECT 1 FROM obligations WHERE (term_id=? OR collection_term_id=?) AND person_id=?)',termId,termId,target),
     guard(db,'NOT EXISTS(SELECT 1 FROM receipts WHERE term_id=? AND person_id=?)',termId,target),
     sql(db,'UPDATE days SET version=version+1 WHERE id IN (SELECT day_id FROM eligibility WHERE term_id=? AND person_id=?)',termId,target),
     // Keep the deleted data needed to reconstruct earlier sheets in the same transaction.
     sql(db,`UPDATE changes SET before_json=json_set(before_json,
       '$.eligible',(SELECT json_group_array(json_array(person_id,day_id,officer,active))
         FROM eligibility WHERE term_id=? AND person_id=?))
       WHERE revision_id=? AND ordinal=0`,termId,target,revision),
     sql(db,'DELETE FROM cells WHERE eligibility_id IN (SELECT id FROM eligibility WHERE term_id=? AND person_id=?)',termId,target),
     sql(db,'DELETE FROM eligibility WHERE term_id=? AND person_id=?',termId,target),
     sql(db,'DELETE FROM appeal_images WHERE appeal_id IN (SELECT id FROM appeals WHERE term_id=? AND person_id=?)',termId,target),
      sql(db,'DELETE FROM appeals WHERE term_id=? AND person_id=?',termId,target),
      sql(db,'DELETE FROM lookup_codes WHERE term_id=? AND person_id=?',termId,target),
     sql(db,'DELETE FROM memberships WHERE term_id=? AND person_id=?',termId,target),
     sql(db,'DELETE FROM people WHERE id=? AND NOT EXISTS(SELECT 1 FROM memberships WHERE person_id=?) AND NOT EXISTS(SELECT 1 FROM receipts WHERE person_id=?) AND NOT EXISTS(SELECT 1 FROM obligations WHERE person_id=?)',target,target,target,target)
   ])
 }
 error(404,'Unknown route')
}
