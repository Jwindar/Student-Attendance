import {accessGuard,authorize,type Actor} from '../accounts/services'
import {all,digest,error,first,guard,record,replay,sql,sqlUuid} from '../core/services'
import {kinds} from '../events/models'
import {clean} from '../rosters/names'
import type {Share} from '../sharing/models'
import {writable,writeGuard} from '../terms/services'

export const APPEAL_WINDOW_MS=7*24*60*60*1000
export const MAX_IMAGES=2
export const MAX_IMAGE_BYTES=200*1024
export const MAX_APPEALS_PER_EVENT=1
export const IMAGE_RETENTION_MS=30*24*60*60*1000

const ALLOWED_MIMES=new Set(['image/jpeg','image/webp','image/png'])

type ValidImage={mime:'image/jpeg'|'image/webp'|'image/png',data:string,size:number}

function validateImage(raw:unknown):ValidImage{
 if(!raw||typeof raw!=='object'||Array.isArray(raw)) error(422,'Invalid image')
 const {mime,data}=raw as Record<string,unknown>
 if(typeof mime!=='string'||!ALLOWED_MIMES.has(mime)) error(422,'Only JPEG, PNG, or WebP images are allowed')
 if(typeof data!=='string') error(422,'Invalid image data')
 if(data.length>300_000) error(422,'Each image must be 200 KB or smaller')
 const cleaned=data.replace(/\s+/g,'')
 if(!cleaned) error(422,'Empty image data')
 let binary:string
 try{ binary=atob(cleaned) }catch{ error(422,'Invalid base64 image data') }
 const size=binary.length
 if(size<=0||size>MAX_IMAGE_BYTES) error(422,'Each image must be 200 KB or smaller')
 const byte=(i:number)=>binary.charCodeAt(i)
 let ok=false
 if(mime==='image/jpeg') ok=size>=3&&byte(0)===0xff&&byte(1)===0xd8&&byte(2)===0xff
 else if(mime==='image/png') ok=size>=8&&byte(0)===0x89&&byte(1)===0x50&&byte(2)===0x4e&&byte(3)===0x47&&byte(4)===0x0d&&byte(5)===0x0a&&byte(6)===0x1a&&byte(7)===0x0a
 else if(mime==='image/webp') ok=size>=12&&byte(0)===0x52&&byte(1)===0x49&&byte(2)===0x46&&byte(3)===0x46&&byte(8)===0x57&&byte(9)===0x45&&byte(10)===0x42&&byte(11)===0x50
 if(!ok) error(422,'Image content does not match declared file type')
 return {mime:mime as ValidImage['mime'],data:cleaned,size}
}

export async function submitAppeal(req:Request,db:D1Database,token:string){
 if(new URL(req.url).search||req.method!=='POST') error(404,'Shared result unavailable')
 const share=await first<Share>(db,'SELECT * FROM shares WHERE digest=? AND active=1',await digest(token))
 if(!share||share.mode!=='lookup') error(404,'Shared result unavailable')
 const len=Number(req.headers.get('Content-Length')||0)
 if(len>700_000) error(422,'Each image must be 200 KB or smaller')
 const body=await req.json<Record<string,unknown>>().catch(()=>error(422,'Invalid request body'))
 if(!body||typeof body!=='object'||Array.isArray(body)) error(422,'Invalid request body')
 const number=typeof body.number==='string'?body.number.trim():''
 const surname=typeof body.surname==='string'?clean(body.surname):''
 const dayId=typeof body.dayId==='string'?body.dayId.trim():''
 if(!number||number.length>128||!surname||surname.length>128) error(404,'Shared result unavailable')
 if(!/^[\w-]{1,128}$/.test(dayId)) error(422,'Invalid event')
 const note=body.note===undefined?'':typeof body.note==='string'?body.note.trim():error(422,'Invalid note')
 if(note.length>500) error(422,'Note must be 500 characters or fewer')
 if(!Array.isArray(body.images)||body.images.length<1||body.images.length>MAX_IMAGES)
  error(422,'Upload 1 or 2 proof images')

 const now=Date.now(),ip=req.headers.get('CF-Connecting-IP')
 const limits=[
  [[share.id,ip,number],10,60000],
  [[share.id,ip],100,60000],
  [[share.id,ip,'appeal'],10,600000]
 ] as const
 const limitKeys=await Promise.all(limits.map(([key])=>digest(key)))
 const limitRes=await db.batch([
  sql(db,'DELETE FROM lookup_limits WHERE expires<=?',now),
  ...limits.map(([, ,ttl],i)=>sql(db,`INSERT INTO lookup_limits VALUES (?,?,1)
   ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts`,limitKeys[i],now+ttl))
 ])
 for(let i=0;i<limits.length;i++){
  const limit=limitRes[i+1].results[0] as {attempts:number}|undefined
  if(!limit||limit.attempts>limits[i][1]) error(429,'Too many attempts. Retry in a minute.')
 }
 const images=body.images.map(validateImage)

 const [matchRes,termRes,dayRes]=await db.batch([
  sql(db,'SELECT m.person_id,m.surname FROM memberships m WHERE m.term_id=? AND m.number=?',share.term_id,number),
  sql(db,'SELECT * FROM terms WHERE id=?',share.term_id),
  sql(db,'SELECT id,state,finalized_at FROM days WHERE id=? AND term_id=?',dayId,share.term_id)
 ])
 const match=matchRes.results[0] as {person_id:string,surname:string}|undefined
 if(!match||clean(match.surname).toLowerCase()!==surname.toLowerCase()) error(404,'Shared result unavailable')
 const t=termRes.results[0] as {state:string}|undefined
 if(!t) error(404,'Unknown term')
 if(t.state!=='open') error(409,'This semester is closed to appeals.')
 const d=dayRes.results[0] as {id:string,state:string,finalized_at:number|null}|undefined
 if(!d||d.state!=='finalized'||d.finalized_at==null) error(409,'This event is not open for appeals.')
 if(now>d.finalized_at+APPEAL_WINDOW_MS) error(409,'The 7-day appeal window for this event has closed.')

 const [eligRes,existingRes]=await db.batch([
  sql(db,`SELECT e.id,(SELECT count(*) FROM checkpoints k LEFT JOIN cells c ON c.eligibility_id=e.id AND c.checkpoint_id=k.id
    WHERE k.day_id=e.day_id AND coalesce(c.value,'unchecked')='unchecked') missed
   FROM eligibility e WHERE e.day_id=? AND e.person_id=? AND e.active=1`,dayId,match.person_id),
  sql(db,'SELECT status FROM appeals WHERE day_id=? AND person_id=?',dayId,match.person_id)
 ])
 const elig=eligRes.results[0] as {id:string,missed:number}|undefined
 if(!elig||elig.missed<1) error(409,'No missed checks found for this event.')
 const existing=existingRes.results as {status:string}[]
 if(existing.some(a=>a.status==='pending')) error(409,'An appeal for this event is already pending review.')
 if(existing.length>=MAX_APPEALS_PER_EVENT) error(409,'An appeal for this event has already been submitted.')

 const id=crypto.randomUUID()
 try{
  await db.batch([
   guard(db,"EXISTS(SELECT 1 FROM terms WHERE id=? AND state='open')",share.term_id),
   guard(db,"EXISTS(SELECT 1 FROM days WHERE id=? AND state='finalized' AND finalized_at IS NOT NULL)",dayId),
   guard(db,"NOT EXISTS(SELECT 1 FROM appeals WHERE day_id=? AND person_id=? AND status='pending')",dayId,match.person_id),
   guard(db,'(SELECT count(*) FROM appeals WHERE day_id=? AND person_id=?)<?',dayId,match.person_id,MAX_APPEALS_PER_EVENT),
   sql(db,`INSERT INTO appeals(id,term_id,day_id,person_id,status,note,created_at)
     VALUES(?,?,?,?,'pending',?,?)`,id,share.term_id,dayId,match.person_id,note,now),
   ...images.map((img,i)=>sql(db,'INSERT INTO appeal_images(id,appeal_id,ordinal,mime,size,data) VALUES(?,?,?,?,?,?)',
    crypto.randomUUID(),id,i,img.mime,img.size,img.data)),
   sql(db,"DELETE FROM appeal_images WHERE appeal_id IN (SELECT id FROM appeals WHERE status<>'pending' AND reviewed_at<=?)",
    now-IMAGE_RETENTION_MS)
  ])
 }catch(e){
  if(/stale_state|UNIQUE constraint failed/i.test(String(e)))
   error(409,'An appeal for this event has already been submitted.')
  throw e
 }
 return {id,status:'pending'}
}

function parseKinds(raw:string):string[]{
 try{ const parsed=JSON.parse(raw); return Array.isArray(parsed)?parsed:[] }catch{ return [] }
}

export async function listAppeals(db:D1Database,actor:Actor,termId:string){
 authorize(actor,'check')
 if(!await first(db,'SELECT 1 FROM terms WHERE id=?',termId)) error(404,'Unknown term')
 const groups=JSON.stringify(actor.groups)
 const rows=await all<{
  id:string,term_id:string,day_id:string,person_id:string,status:string,note:string,
  created_at:number,reviewed_at:number|null,remarks:string,approved_checkpoints:string,version:number,
  student_name:string,student_number:string,group_id:string,day_title:string,day_date:string,
  reviewer_name:string|null,image_count:number
 }>(db,`SELECT a.id,a.term_id,a.day_id,a.person_id,a.status,a.note,
   a.created_at,a.reviewed_at,a.remarks,a.approved_checkpoints,a.version,
   m.name student_name,m.number student_number,m.group_id,
   d.title day_title,d.date day_date,rev.name reviewer_name,
   (SELECT count(*) FROM appeal_images i WHERE i.appeal_id=a.id) image_count
  FROM appeals a
  JOIN days d ON d.id=a.day_id
  JOIN memberships m ON m.term_id=a.term_id AND m.person_id=a.person_id
  JOIN eligibility e ON e.day_id=a.day_id AND e.person_id=a.person_id
  LEFT JOIN accounts rev ON rev.id=a.reviewed_by
  WHERE a.term_id=?
   AND (?='[]' OR (m.group_id IN (SELECT value FROM json_each(?)) AND e.group_id IN (SELECT value FROM json_each(?))))
  ORDER BY CASE WHEN a.status='pending' THEN 0 ELSE 1 END, a.created_at DESC`,
  termId,groups,groups,groups)
 return {
  appeals:rows.map(r=>({
   id:r.id,termId:r.term_id,dayId:r.day_id,personId:r.person_id,
   studentName:r.student_name,studentNumber:r.student_number,group:r.group_id,
   dayTitle:r.day_title,dayDate:r.day_date,status:r.status,note:r.note,
   createdAt:r.created_at,reviewedAt:r.reviewed_at,reviewerName:r.reviewer_name,
   remarks:r.remarks,approvedCheckpoints:parseKinds(r.approved_checkpoints),
   imageCount:r.image_count,version:r.version
  }))
 }
}

type AppealRecord={
 id:string,term_id:string,day_id:string,person_id:string,status:string,note:string,
 created_at:number,reviewed_at:number|null,remarks:string,approved_checkpoints:string,version:number,
 student_name:string,student_number:string,current_group:string,frozen_group:string,elig_id:string,elig_active:number,
 day_title:string,day_date:string,day_state:string,day_version:number,reviewer_name:string|null
}

async function loadAppeal(db:D1Database,id:string){
 const row=await first<AppealRecord>(db,`SELECT a.id,a.term_id,a.day_id,a.person_id,a.status,a.note,
   a.created_at,a.reviewed_at,a.remarks,a.approved_checkpoints,a.version,
   m.name student_name,m.number student_number,m.group_id current_group,
   e.id elig_id,e.group_id frozen_group,e.active elig_active,
   d.title day_title,d.date day_date,d.state day_state,d.version day_version,
   rev.name reviewer_name
  FROM appeals a
  JOIN days d ON d.id=a.day_id
  JOIN memberships m ON m.term_id=a.term_id AND m.person_id=a.person_id
  JOIN eligibility e ON e.day_id=a.day_id AND e.person_id=a.person_id
  LEFT JOIN accounts rev ON rev.id=a.reviewed_by
  WHERE a.id=?`,id)
 if(!row) error(404,'Appeal not found')
 return row
}

export async function getAppeal(db:D1Database,actor:Actor,id:string){
 authorize(actor,'check')
 const row=await loadAppeal(db,id)
 authorize(actor,'check',row.frozen_group)
 authorize(actor,'check',row.current_group)
 const [cpRes,imgRes]=await db.batch([
  sql(db,`SELECT k.id,k.kind,coalesce(c.value,'unchecked') value,coalesce(c.version,0) version
   FROM checkpoints k LEFT JOIN cells c ON c.eligibility_id=? AND c.checkpoint_id=k.id
   WHERE k.day_id=?`,row.elig_id,row.day_id),
  sql(db,'SELECT id,mime,data FROM appeal_images WHERE appeal_id=? ORDER BY ordinal',id)
 ])
 const checkpoints=cpRes.results as {id:string,kind:string,value:string,version:number}[]
 checkpoints.sort((a,b)=>kinds.indexOf(a.kind)-kinds.indexOf(b.kind))
 const images=imgRes.results as {id:string,mime:string,data:string}[]
 return {
  appeal:{
   id:row.id,termId:row.term_id,dayId:row.day_id,personId:row.person_id,
   studentName:row.student_name,studentNumber:row.student_number,group:row.current_group,
   dayTitle:row.day_title,dayDate:row.day_date,dayState:row.day_state,
   status:row.status,note:row.note,createdAt:row.created_at,
   reviewedAt:row.reviewed_at,reviewerName:row.reviewer_name,
   remarks:row.remarks,approvedCheckpoints:parseKinds(row.approved_checkpoints),version:row.version
  },
  checkpoints,images
 }
}

export async function reviewAppeal(req:Request,db:D1Database,actor:Actor,id:string){
 authorize(actor,'check')
 const input=await req.json<Record<string,unknown>>().catch(()=>error(422,'Invalid review request'))
 if(!input||typeof input!=='object'||Array.isArray(input)) error(422,'Invalid review request')
 const decision=input.decision
 if(decision!=='approved'&&decision!=='rejected') error(422,'Invalid decision')
 const remarks=input.remarks===undefined?'':typeof input.remarks==='string'?input.remarks.trim():error(422,'Invalid remarks')
 if(remarks.length>500) error(422,'Remarks must be 500 characters or fewer')
 const version=input.version
 if(typeof version!=='number'||!Number.isSafeInteger(version)||version<1) error(422,'Invalid version')

 const row=await loadAppeal(db,id)
 authorize(actor,'check',row.frozen_group)
 authorize(actor,'check',row.current_group)
 const key=req.headers.get('Idempotency-Key')??''
 const scope=decision==='approved'?'sheet:'+row.term_id:'appeals:'+row.term_id
 const info={actor:actor.id,scope,key,payload:{id,decision,checkpoints:input.checkpoints??[],remarks,version}}
 const prior=await replay(db,info)
 if(prior) return prior

 await writable(db,row.term_id)
 if(row.status!=='pending') error(409,'This appeal has already been reviewed')
 if(row.version!==version) error(409,'Appeal changed. Refresh and review again.')
 const now=Date.now()

 if(decision==='rejected'){
  const changes=[{
   kind:'appeal',id:row.id,
   before:{status:'pending'},
   after:{termId:row.term_id,dayId:row.day_id,personId:row.person_id,status:'rejected',remarks}
  }]
  return record(db,{...info,id:row.id,version:version+1,changes},()=>[
   accessGuard(db,actor),
   writeGuard(db,row.term_id),
   guard(db,"EXISTS(SELECT 1 FROM appeals WHERE id=? AND status='pending' AND version=?)",row.id,version),
   sql(db,"UPDATE appeals SET status='rejected',reviewed_by=?,reviewed_at=?,remarks=?,version=version+1 WHERE id=?",
    actor.id,now,remarks,row.id),
   sql(db,"DELETE FROM appeal_images WHERE appeal_id IN (SELECT id FROM appeals WHERE status<>'pending' AND reviewed_at<=?)",
    now-IMAGE_RETENTION_MS)
  ])
 }

 if(row.day_state!=='finalized') error(409,'This event must be finalized before approving an appeal')
 if(!row.elig_active) error(409,'Student is not eligible for this event')
 if(!Array.isArray(input.checkpoints)||!input.checkpoints.length) error(422,'Select at least one missed check to approve')
 const selectedIds=input.checkpoints as unknown[]
 if(selectedIds.some(x=>typeof x!=='string'||!/^[\w-]{1,128}$/.test(x))||new Set(selectedIds).size!==selectedIds.length)
  error(422,'Invalid checkpoint selection')

 const currentChecks=await all<{id:string,kind:string,value:string,version:number}>(db,`SELECT k.id,k.kind,
   coalesce(c.value,'unchecked') value,coalesce(c.version,0) version
  FROM checkpoints k LEFT JOIN cells c ON c.eligibility_id=? AND c.checkpoint_id=k.id
  WHERE k.day_id=?`,row.elig_id,row.day_id)
 const byId=new Map(currentChecks.map(c=>[c.id,c]))
 const chosen=(selectedIds as string[]).map(cid=>{
  const c=byId.get(cid)
  if(!c) error(422,'Checkpoint does not belong to this event')
  if(c.value!=='unchecked') error(409,'One or more selected checks are no longer unchecked')
  return c
 })
 chosen.sort((a,b)=>kinds.indexOf(a.kind)-kinds.indexOf(b.kind))

 const lockedDebt=await first(db,`SELECT 1 FROM obligations o JOIN terms t ON t.id=o.collection_term_id
  WHERE o.day_id=? AND o.person_id=? AND t.state<>'open' LIMIT 1`,row.day_id,row.person_id)
 if(lockedDebt) error(409,'Cannot adjust fines because a linked balance is in a closed semester')

 const payload=JSON.stringify(chosen.map(c=>({checkpoint:c.id,version:c.version})))
 const approvedKinds=chosen.map(c=>c.kind)
 const changes=[
  ...chosen.map(c=>{
   const refs={termId:row.term_id,dayId:row.day_id,personId:row.person_id,checkpointId:c.id,groupId:row.frozen_group,source:'appeal'}
   return {
    kind:'cell',id:row.person_id+':'+c.id,
    before:{...refs,value:'unchecked',reason:'',version:c.version},
    after:{...refs,value:'checked',reason:'',version:c.version+1}
   }
  }),
  {
   kind:'appeal',id:row.id,
   before:{status:'pending'},
   after:{termId:row.term_id,dayId:row.day_id,personId:row.person_id,status:'approved',remarks,count:chosen.length}
  }
 ]
 return record(db,{...info,id:row.id,version:version+1,changes},revision=>[
  accessGuard(db,actor),
  writeGuard(db,row.term_id),
  guard(db,"EXISTS(SELECT 1 FROM appeals WHERE id=? AND status='pending' AND version=?)",row.id,version),
  guard(db,"EXISTS(SELECT 1 FROM days WHERE id=? AND state='finalized' AND version=?)",row.day_id,row.day_version),
  guard(db,'EXISTS(SELECT 1 FROM eligibility WHERE id=? AND active=1 AND group_id=?)',row.elig_id,row.frozen_group),
  guard(db,'EXISTS(SELECT 1 FROM memberships WHERE term_id=? AND person_id=? AND group_id=?)',row.term_id,row.person_id,row.current_group),
  guard(db,`NOT EXISTS(SELECT 1 FROM obligations o JOIN terms t ON t.id=o.collection_term_id
   WHERE o.day_id=? AND o.person_id=? AND t.state<>'open')`,row.day_id,row.person_id),
  guard(db,`(SELECT count(*) FROM json_each(?) j
   JOIN checkpoints k ON k.day_id=? AND k.id=j.value->>'$.checkpoint'
   LEFT JOIN cells c ON c.eligibility_id=? AND c.checkpoint_id=k.id
   WHERE coalesce(c.value,'unchecked')='unchecked' AND coalesce(c.version,0)=j.value->>'$.version')=?`,
   payload,row.day_id,row.elig_id,chosen.length),
  sql(db,`INSERT INTO cells(day_id,eligibility_id,checkpoint_id,value,reason,version,revision_id)
   SELECT ?,?,j.value->>'$.checkpoint','checked','',(j.value->>'$.version')+1,? FROM json_each(?) j WHERE true
   ON CONFLICT(eligibility_id,checkpoint_id) DO UPDATE SET value='checked',reason='',version=excluded.version,revision_id=excluded.revision_id`,
   row.day_id,row.elig_id,revision,payload),
  sql(db,`INSERT INTO adjustments(id,obligation_id,amount,revision_id)
   SELECT ${sqlUuid},obligation_id,delta,? FROM assessment_deltas
   WHERE day_id=? AND person_id=? AND obligation_id IS NOT NULL AND delta<>0`,
   revision,row.day_id,row.person_id),
  sql(db,`UPDATE obligations SET version=version+1 WHERE day_id=? AND person_id=? AND EXISTS(
   SELECT 1 FROM adjustments WHERE obligation_id=obligations.id AND revision_id=?)`,
   row.day_id,row.person_id,revision),
  sql(db,`UPDATE appeals SET status='approved',reviewed_by=?,reviewed_at=?,remarks=?,approved_checkpoints=?,version=version+1 WHERE id=?`,
   actor.id,now,remarks,JSON.stringify(approvedKinds),row.id),
  sql(db,"DELETE FROM appeal_images WHERE appeal_id IN (SELECT id FROM appeals WHERE status<>'pending' AND reviewed_at<=?)",
   now-IMAGE_RETENTION_MS)
 ])
}
