import {accessGuard,type Actor} from '../accounts/services'
import {prepareChecks} from '../attendance/services'
import {all,digest,error,first,guard,publish,record,replay,sql,stage} from '../core/services'
import type {Day} from '../events/models'
import {day,label} from '../events/services'
import {writable,writeGuard} from '../terms/services'
import type {Entry,Preview,Target} from './models'

function allowed(a:Actor,r:{current:string,frozen:string}){
 return !a.groups.length||[r.current,r.frozen].every(g=>a.groups.includes(g))
}
async function editable(db:D1Database,d:Day){
 await writable(db,d.term_id)
 if(!['open','reopened'].includes(d.state)) error(409,'Open attendance first')
}
const entries=`SELECT p.number,p.id person,m.group_id current,e.group_id frozen,e.active,
 k.id checkpoint,k.kind,coalesce(c.version,0) version,c.value,c.revision_id owner,
 h.after_json->>'$.source' source FROM json_each(?) j
 JOIN people p ON p.number=j.value->>'$.number'
 JOIN memberships m ON m.person_id=p.id AND m.term_id=?
 LEFT JOIN eligibility e ON e.person_id=p.id AND e.day_id=?
 LEFT JOIN checkpoints k ON k.day_id=e.day_id AND k.kind=j.value->>'$.kind'
 LEFT JOIN cells c ON c.eligibility_id=e.id AND c.checkpoint_id=k.id
 LEFT JOIN changes h ON h.revision_id=c.revision_id AND h.kind='cell' AND h.resource_id=p.id||':'||k.id`

export async function preview(db:D1Database,a:Actor,d:Day,input:unknown,key:string){
 if(!key.trim()||key.length>128) error(422,'Invalid request key')
 await editable(db,d)
 if(!Array.isArray(input)||!input.length||input.length>2000) error(422,'Select 1 to 2000 rows')
 const mapped=input.map(r=>{
   const number=typeof r?.number==='string'?r.number.trim():''
   const match=typeof r?.timestamp==='string'&&/^(\d{4}-\d{2}-\d{2})[T ]([01]\d:[0-5]\d|2[0-3]:[0-5]\d)(?::[0-5]\d)?$/.exec(r.timestamp.trim())
   if(!number||number.length>128||!match) return {status:'invalid'}
   if(match[1]!==d.date) return {status:'wrong date'}
   const kind=Object.keys(d.windows).find(k=>d.windows[k][0]<=match[2]&&match[2]<d.windows[k][1])
   if(!kind) return {status:'outside'}
   if(!d.checkpoints.some(c=>c.kind===kind)) return {status:'disabled',kind}
   return {number,kind}
 })
 const data=await all<Entry & {idx:number}>(db,entries.replace('SELECT ','SELECT j.key idx,'),
   JSON.stringify(mapped),d.term_id,d.id)
 const indexed=new Map(data.map(r=>[r.idx,r]))
 const seen=new Set<string>(),targets:Target[]=[]
 const rows=mapped.map(({status,kind},i)=>{
   if(status) return {status,kind}
   const r=indexed.get(i)
   if(!r) return {status:'unknown',kind}
   if(!r.active||!allowed(a,r)) return {status:'restricted',kind}
   const {person,checkpoint,number,version,current,frozen}=r
   const key=person+':'+checkpoint
   if(version&&r.source!=='import'&&r.source!=='undo') return {status:'manual',kind}
   if(seen.has(key)||version&&r.value!=='unchecked') return {status:'duplicate',kind}
   seen.add(key)
   targets.push({day:d.id,person,checkpoint,number,version,current,frozen,value:'checked'})
   return {status:'matched',kind}
 })
 await sql(db,`DELETE FROM chunks WHERE op IN (
   SELECT op FROM import_previews WHERE expires<=unixepoch() AND day_id=?
 )`,d.id).run()
 const token=await digest(['import-preview',a.id,key]),op=await digest(token),scope='sheet:'+d.term_id
 const chunks=Array.from({length:Math.max(1,Math.ceil(targets.length/200))},(_,i)=>targets.slice(i*200,i*200+200))
 // Bind the original input, including rejected rows, without storing raw CSV.
 const parts=[{inputDigest:await digest(input)},...chunks]
 const manifest=await Promise.all(parts.map(digest))
 await db.batch([
   sql(db,'INSERT INTO operations VALUES (?,?,?,?,NULL) ON CONFLICT(op) DO NOTHING',op,a.id,scope,JSON.stringify(manifest)),
   sql(db,'INSERT INTO import_previews VALUES (?,?,?,unixepoch()+600,?) ON CONFLICT(op) DO NOTHING',op,d.id,d.version,targets.length)
 ])
 const prior=await first(db,`SELECT 1 FROM import_previews JOIN operations USING(op)
   WHERE op=? AND actor=? AND scope=? AND manifest=? AND published IS NULL
   AND day_id=? AND version=? AND expires>unixepoch()`,op,a.id,scope,JSON.stringify(manifest),d.id,d.version)
 if(!prior) error(409,'Preview changed or expired. Start a new preview.')
 for(const [i,part] of parts.entries()) await stage(db,{op,scope,actor:a.id,manifest},i,part)
 return {token,rows,count:targets.length}
}

const ownership=` FROM changes h LEFT JOIN people p ON p.id=h.after_json->>'$.personId'
 LEFT JOIN memberships m ON m.person_id=h.after_json->>'$.personId' AND m.term_id=h.after_json->>'$.termId'
 LEFT JOIN eligibility e ON e.person_id=h.after_json->>'$.personId' AND e.day_id=h.after_json->>'$.dayId'
 LEFT JOIN checkpoints k ON k.id=h.after_json->>'$.checkpointId'
 LEFT JOIN cells c ON c.eligibility_id=e.id AND c.checkpoint_id=k.id
 WHERE h.kind='cell' AND h.revision_id=`
async function batchCells(db:D1Database,a:Actor,id:string){
 const rows=await all<Entry>(db,`SELECT coalesce(p.id,h.after_json->>'$.personId') person,coalesce(p.number,h.after_json->>'$.personId') number,
 coalesce(m.group_id,h.after_json->>'$.groupId') current,coalesce(e.group_id,h.after_json->>'$.groupId') frozen,
 coalesce(e.active,0) active,coalesce(k.id,h.after_json->>'$.checkpointId') checkpoint,
 coalesce(k.kind,'') kind,coalesce(c.version,0) version,c.revision_id owner`+ownership+'?',id)
 if(rows.some(r=>!allowed(a,r))) error(403,'Batch unavailable')
 return rows
}

export async function confirm(db:D1Database,a:Actor,d:Day,token:unknown,key:string){
 const op=await digest(label(token)),scope='sheet:'+d.term_id
 const request={actor:a.id,scope,key,payload:{op,day:d.id}}
 const p=await first<Preview>(db,`SELECT * FROM import_previews JOIN operations USING(op)
 WHERE op=? AND actor=? AND scope=? AND day_id=?`,op,a.id,scope,d.id)
 if(!p) error(409,'Preview unavailable')
 const saved=await replay(db,request)
 if(saved){
   await batchCells(db,a,saved.revisionId)
   return {...saved,count:p.count}
 }
 await editable(db,d)
 if(p.published||p.version!==d.version||p.expires*1000<=Date.now()) error(409,'Preview again')
 const parts=await all<{data:string}>(db,'SELECT data FROM chunks WHERE op=? ORDER BY part',op)
 const targets:Target[]=parts.flatMap(r=>{
   const data=JSON.parse(r.data)
   // Old previews contain only arrays. New previews also include a digest header.
   return Array.isArray(data)?data:[]
 })
 if(targets.length!==p.count) error(409,'Incomplete preview')
 const {changes,build}=await prepareChecks(db,a,targets,'import')
 const operation={op,scope,actor:a.id,manifest:JSON.parse(p.manifest)}
 const result=await record(db,{...request,changes,id:d.id,version:d.version},rev=>[
   ...publish(db,operation,rev,guard(db,`EXISTS(SELECT 1 FROM days d JOIN import_previews i
     ON i.day_id=d.id WHERE i.op=? AND i.expires>unixepoch() AND d.version=i.version AND d.state IN ('open','reopened'))`,op),
     guard(db,`(SELECT count(*) FROM json_each(?) j JOIN people p ON p.id=j.value->>'$.person'
     JOIN memberships m ON m.person_id=p.id AND m.term_id=?
     JOIN eligibility e ON e.person_id=p.id AND e.day_id=?
     WHERE p.number=j.value->>'$.number' AND m.group_id=j.value->>'$.current'
     AND e.group_id=j.value->>'$.frozen')=?`,JSON.stringify(targets),d.term_id,d.id,p.count)),
   accessGuard(db,a),writeGuard(db,d.term_id),...build(rev),sql(db,'DELETE FROM chunks WHERE op=?',op)
 ])
 return {...result,count:p.count}
}

// Published imports outlive the private staging tables, including after recovery.
const publishedCells=`FROM revisions r JOIN changes h ON h.revision_id=r.revision_id
 AND h.kind='cell' AND h.after_json->>'$.source'='import'
 AND h.after_json->>'$.dayId'=r.resource_id AND r.scope='sheet:'||(h.after_json->>'$.termId')`

export async function batches(db:D1Database,a:Actor,d:Day){
 const groups=JSON.stringify(a.groups)
 const batches=await all<{revisionId:string,time:string,actor:string,count:number,undone:number}>(db,
   `SELECT r.revision_id revisionId,r.created_at time,a.name actor,count(*) count,u.batch IS NOT NULL undone
   ${publishedCells}
   JOIN accounts a ON a.id=r.actor LEFT JOIN import_undos u ON u.batch=r.revision_id
   WHERE r.resource_id=? AND r.scope=? AND (?='admin' OR r.actor=?)
   AND (?='[]' OR NOT EXISTS(SELECT 1`+ownership+`r.revision_id
   AND (coalesce(m.group_id,h.after_json->>'$.groupId') NOT IN (SELECT value FROM json_each(?)) OR coalesce(e.group_id,h.after_json->>'$.groupId') NOT IN (SELECT value FROM json_each(?)))))
   GROUP BY r.revision_id ORDER BY r.seq DESC LIMIT 50`,d.id,'sheet:'+d.term_id,a.role,a.id,groups,groups,groups)
 return {batches:batches.map(b=>({...b,undone:!!b.undone}))}
}

export async function undo(db:D1Database,a:Actor,id:string,why:unknown,key:string){
 const reason=label(why,500)
 const p=await first<{day_id:string,actor:string,count:number}>(db,`SELECT r.resource_id day_id,r.actor,count(*) count
   ${publishedCells} WHERE r.revision_id=? GROUP BY r.revision_id`,id)
 if(!p||!p.count||a.role!=='admin'&&a.id!==p.actor) error(403,'Batch unavailable')
 const d=await day(db,p.day_id)
 const rows=await batchCells(db,a,id)
 if(rows.length!==p.count) error(409,'Incomplete batch')
 const request={actor:a.id,scope:'sheet:'+d.term_id,key,payload:{batch:id,reason}}
 const saved=await replay(db,request)
 const previous=await first<{restored:number,conflicts:string}>(db,'SELECT * FROM import_undos WHERE batch=?',id)
 if(saved&&previous){
   const conflicts=JSON.parse(previous.conflicts)
   return {...saved,restored:previous.restored,skipped:conflicts.length,conflicts}
 }
 if(previous) error(409,'Batch already undone')
 await editable(db,d)
 const owned=(r:Entry)=>r.active&&r.owner===id
 const checks=rows.filter(owned).map(({person,checkpoint,version})=>({
   day:d.id,person,checkpoint,version,value:'unchecked' as const
 }))
 const conflicts=rows.filter(r=>!owned(r)).map(({number,kind})=>({number,kind}))
 const {changes,build}=await prepareChecks(db,a,checks,'undo')
 changes.push({kind:'importUndo',id,before:null,after:{dayId:d.id,reason,count:checks.length,source:'undo'}})
 const result=await record(db,{...request,changes,id,version:d.version},rev=>[
   accessGuard(db,a),writeGuard(db,d.term_id),
   guard(db,'EXISTS(SELECT 1 FROM days WHERE id=? AND version=?)',d.id,d.version),
   ...build(rev),sql(db,'INSERT INTO import_undos VALUES (?,?,?,?)',id,rev,checks.length,JSON.stringify(conflicts))
 ])
 return {...result,restored:checks.length,skipped:conflicts.length,conflicts}
}
