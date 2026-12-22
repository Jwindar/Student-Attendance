import {rollover} from './rollover'
import type {Env,Change} from '../core/models'
import {all,error,first,guard,record,replay,sql} from '../core/services'
import {accessGuard,admin,authorize,user} from '../accounts/services'
import type {Term} from './models'
import {label,term} from './services'

export async function terms(req:Request,env:Env,path:string){
 const actor=await user(req,env)
 const db=env.DB
 if(path==='/terms' && req.method==='GET'){
   authorize(actor,'read')
   const rows=await all<Term>(db,'SELECT * FROM terms ORDER BY active DESC,year DESC,semester DESC')
   return {terms:rows.map(row=>({...row,active:!!row.active}))}
 }
 const move=path.match(/^\/terms\/([\w-]+)\/rollover\/(preview|confirm)$/)
 if(move && req.method==='POST') return rollover(req,db,actor,move[1],move[2])
 const remove=req.method==='DELETE'?path.match(/^\/terms\/([\w-]+)$/)?.[1]:undefined
 if(remove){
   admin(actor)
   const input=await req.json<Record<string,unknown>>()
   if(!input||typeof input!=='object'||Array.isArray(input)) error(422,'Invalid term')
   const info={actor:actor.id,scope:'terms',key:req.headers.get('Idempotency-Key')??'',payload:{path,input}}
   const saved=await replay(db,info)
   if(saved) return saved
   const before=await term(db,remove)
   if(input.version!==before.version) error(409,'Term changed')
   const reason=typeof input.reason==='string'?input.reason.trim():''
   if(!reason) error(422,'Provide a reason')
   if(reason.length>500) error(422,'Reason too long')
   const linked=await first(db,`SELECT 1 FROM carry_links WHERE from_term_id=? OR to_term_id=?
     UNION ALL SELECT 1 FROM obligations WHERE (term_id=? AND collection_term_id<>?) OR (collection_term_id=? AND term_id<>?)
     UNION ALL SELECT 1 FROM allocations a JOIN receipts r ON r.id=a.receipt_id JOIN obligations o ON o.id=a.obligation_id
       WHERE (r.term_id=? AND o.term_id<>?) OR (o.term_id=? AND r.term_id<>?) LIMIT 1`,
     remove,remove,remove,remove,remove,remove,remove,remove,remove,remove)
   if(linked) error(409,'Cannot delete a semester with carried-over balances linked to another semester')
   const id=remove, version=before.version+1
   return record(db,{...info,id,version,changes:[{kind:'term',id,before,after:{action:'delete',reason}}]},()=>[
     accessGuard(db,actor),
     guard(db,'(SELECT version FROM terms WHERE id=?)=?',id,before.version),
     guard(db,'NOT EXISTS(SELECT 1 FROM carry_links WHERE from_term_id=? OR to_term_id=?)',id,id),
     guard(db,'NOT EXISTS(SELECT 1 FROM obligations WHERE (term_id=? AND collection_term_id<>?) OR (collection_term_id=? AND term_id<>?))',id,id,id,id),
     guard(db,`NOT EXISTS(SELECT 1 FROM allocations a JOIN receipts r ON r.id=a.receipt_id JOIN obligations o ON o.id=a.obligation_id
       WHERE (r.term_id=? AND o.term_id<>?) OR (o.term_id=? AND r.term_id<>?))`,id,id,id,id),
     sql(db,'DELETE FROM reversals WHERE receipt_id IN (SELECT id FROM receipts WHERE term_id=?)',id),
     sql(db,'DELETE FROM allocations WHERE receipt_id IN (SELECT id FROM receipts WHERE term_id=?) OR obligation_id IN (SELECT id FROM obligations WHERE term_id=?)',id,id),
     sql(db,'DELETE FROM receipts WHERE term_id=?',id),
     sql(db,'DELETE FROM adjustments WHERE obligation_id IN (SELECT id FROM obligations WHERE term_id=?)',id),
     sql(db,'DELETE FROM obligations WHERE term_id=?',id),
     sql(db,'DELETE FROM cells WHERE day_id IN (SELECT id FROM days WHERE term_id=?)',id),
     sql(db,'DELETE FROM billing_previews WHERE day_id IN (SELECT id FROM days WHERE term_id=?)',id),
     sql(db,'DELETE FROM import_previews WHERE day_id IN (SELECT id FROM days WHERE term_id=?)',id),
     sql(db,'DELETE FROM appeal_images WHERE appeal_id IN (SELECT id FROM appeals WHERE term_id=?)',id),
      sql(db,'DELETE FROM appeals WHERE term_id=?',id),
      sql(db,'DELETE FROM eligibility_previews WHERE day_id IN (SELECT id FROM days WHERE term_id=?)',id),
     sql(db,'DELETE FROM eligibility WHERE term_id=?',id),
     sql(db,'DELETE FROM checkpoints WHERE day_id IN (SELECT id FROM days WHERE term_id=?)',id),
     sql(db,'DELETE FROM days WHERE term_id=?',id),
     sql(db,'DELETE FROM lookup_codes WHERE term_id=?',id),
     sql(db,'DELETE FROM shares WHERE term_id=?',id),
     sql(db,'DELETE FROM roster_previews WHERE term_id=?',id),
     sql(db,'DELETE FROM restore_previews WHERE term=?',id),
     sql(db,'DELETE FROM rollover_choices WHERE token IN (SELECT token FROM rollover_previews WHERE term_id=?)',id),
     sql(db,'DELETE FROM rollover_previews WHERE term_id=?',id),
     sql(db,'DELETE FROM memberships WHERE term_id=?',id),
     sql(db,'DELETE FROM terms WHERE id=?',id)
   ])
 }
 const target=path.match(/^\/terms\/([\w-]+)\/state$/)?.[1]
 if(req.method!=='POST'||(!target && path!=='/terms')) error(404,'Unknown route')
 admin(actor)
 const input=await req.json<Record<string,unknown>>()
 if(!input||typeof input!=='object'||Array.isArray(input)) error(422,'Invalid term')
 const info={actor:actor.id,scope:'terms',key:req.headers.get('Idempotency-Key')??'',payload:{path,input}}
 const saved=await replay(db,info)
 if(saved) return saved
 const before=target?await term(db,target):null
 const id=target??crypto.randomUUID()
 const version=(before?.version??0)+1
 const action=before?input.action:'create'
 const reason=typeof input.reason==='string'?input.reason.trim():''
 let after:Term
 if(before){
   if(input.version!==before.version) error(409,'Term changed')
   if((action==='unlock'||action==='unarchive')&&!reason) error(422,'Provide a reason')
   if(reason.length>500) error(422,'Reason too long')
   after={...before,version}
   if(action==='lock' && before.state==='open') after.state='locked'
   else if(action==='unlock' && before.state==='locked') after.state='open'
   else if(action==='archive' && before.state!=='archived'){
     after.state='archived'
     after.active=0
   }else if(action==='unarchive' && before.state==='archived') after.state='locked'
   else if(action==='activate' && before.state!=='archived' && !before.active) after.active=1
   else error(422,'Invalid term transition')
 }else{
   const {year,semester,active=false}=input
   if(typeof active!=='boolean') error(422,'Invalid active flag')
   after={id,year:label(year),semester:label(semester),active:Number(active),state:'open',version}
 }
 const changes:Change[]=[{kind:'term',id,before,after:{...after,action,reason}}]
 const batch:D1PreparedStatement[]=[accessGuard(db,actor)]
 if(after.active && !before?.active){
   const old=await first<Term>(db,'SELECT * FROM terms WHERE active=1')
   // Compare the selection the admin saw, then guard that snapshot in the batch.
   if(action==='activate'||input.expectedActive!==undefined){
     const expected=input.expectedActive
     if(expected===null){
       if(old) error(409,'Active term changed')
     }else{
       if(!expected||typeof expected!=='object'||!('id' in expected)||typeof expected.id!=='string'||!expected.id||
          !('version' in expected)||typeof expected.version!=='number'||!Number.isSafeInteger(expected.version)||expected.version<1)
         error(422,'Provide the expected active term or null')
       if(!old||expected.id!==old.id||expected.version!==old.version) error(409,'Active term changed')
     }
   }
   if(old){
     changes.push({kind:'term',id:old.id,before:old,after:{...old,active:0,version:old.version+1}})
     batch.push(guard(db,'EXISTS(SELECT 1 FROM terms WHERE id=? AND version=? AND active=1)',old.id,old.version),
       sql(db,'UPDATE terms SET active=0,version=version+1 WHERE id=?',old.id))
   }else batch.push(guard(db,'NOT EXISTS(SELECT 1 FROM terms WHERE active=1)'))
 }
 if(before){
   batch.push(guard(db,'(SELECT version FROM terms WHERE id=?)=?',id,before.version),
     sql(db,'UPDATE terms SET active=?,state=?,version=? WHERE id=?',after.active,after.state,version,id))
   if(action==='archive')
     batch.push(sql(db,"DELETE FROM appeal_images WHERE appeal_id IN (SELECT id FROM appeals WHERE term_id=? AND status<>'pending')",id))
 }else batch.push(sql(db,'INSERT INTO terms(id,year,semester,active,state,version) VALUES(?,?,?,?,?,?)',
    id,after.year,after.semester,after.active,after.state,version))
 return record(db,{...info,id,version,changes},()=>batch)
}
