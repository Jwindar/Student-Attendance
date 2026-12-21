import {all,error,first,guard,record,replay,sql} from '../core/services'
import {authorize,type Actor} from '../accounts/services'
import type {Cell,Row,DayCheck} from '../attendance/models'
import {prepareChecks} from '../attendance/services'
import {groups,type Day} from '../events/models'
import {label} from '../events/services'
import {writable} from '../terms/services'

type Entry={n:number,id:string,time:string,actor:string,actorId:string,kind:string,resource:string,b:string,a:string}
const fields=`r.rowid n,r.revision_id id,r.created_at time,u.name actor,r.actor actorId,
 c.kind,c.resource_id resource,c.before_json b,c.after_json a`
const join=` JOIN revisions r ON r.revision_id=c.revision_id JOIN accounts u ON u.id=r.actor `
const termDays=`SELECT id FROM days WHERE term_id=? UNION SELECT resource_id FROM changes
 WHERE kind='day' AND after_json->>'action'='delete' AND after_json->>'termId'=?`
const scope=`(r.scope IN (?,?) OR (r.scope IN ('events','billing') AND r.resource_id IN
 (${termDays})) OR (c.kind='term' AND c.resource_id=?))`
const params=(term:string)=>[term,'sheet:'+term,term,term,term]
const source=(e:Entry)=>e.kind==='cell'?JSON.parse(e.a).source:e.kind
export function checkGroup(group:string){
 if(!groups.includes(group)) error(422,'Unknown group')
}
type Member={id:string,name:string,number:string,group:string,version:number}
type Eligible={person:string,day:string,officer:number,active:number}
const key=(p:string,d:string)=>p+':'+d
async function projection(db:D1Database,term:string,group:string,n:number){
 // First later change supplies the membership and eligibility before-images.
 const members=await all<Member>(db,`WITH moved AS (
   SELECT c.resource_id person,c.before_json data,min(r.rowid) n
   FROM changes c JOIN revisions r ON r.revision_id=c.revision_id
   WHERE c.kind='membership' AND r.scope=? AND r.rowid>? GROUP BY c.resource_id
 ), added AS (
   SELECT j.value->>'personId' person,r.rowid n FROM changes c JOIN revisions r ON r.revision_id=c.revision_id,
   json_each(c.after_json) j WHERE c.kind='enroll' AND c.resource_id=? AND r.rowid>?
 ), roster AS (
   SELECT coalesce(m.person_id,x.person) id,coalesce(x.data->>'name',m.name) name,coalesce(x.data->>'studentNumber',m.number,'') number,
    coalesce(x.data->>'group',m.group_id) "group",coalesce(x.data->>'version',m.version) version,x.n
   FROM (SELECT * FROM memberships WHERE term_id=?) m FULL JOIN moved x ON x.person=m.person_id
 )
 SELECT id,name,number,"group",version FROM roster WHERE "group"=?
 AND NOT EXISTS(SELECT 1 FROM added a WHERE a.person=roster.id AND (roster.n IS NULL OR a.n<roster.n))
 ORDER BY name,number`,term,n,term,n,term,group)
 const people=JSON.stringify(members.map(m=>m.id))
 const removed=` FROM changes c JOIN revisions r ON r.revision_id=c.revision_id,
   json_each(c.before_json,?) j WHERE c.kind IN ('day','membership') AND c.after_json->>'action'='delete'
   AND c.after_json->>'termId'=? AND r.rowid>?`
 const eligible=await all<Eligible>(db,`WITH saved(person_id,day_id,officer,active) AS (
   SELECT person_id,day_id,officer,active FROM eligibility WHERE term_id=?
   UNION ALL SELECT j.value->>0,j.value->>1,j.value->>2,j.value->>3 ${removed}
 )
 SELECT e.person_id person,e.day_id day,e.officer,
 coalesce((SELECT c.before_json->>'active' FROM changes c JOIN revisions r ON r.revision_id=c.revision_id
 WHERE c.kind='eligibility' AND c.resource_id=e.day_id AND c.before_json->>'personId'=e.person_id
 AND r.rowid>? ORDER BY r.rowid LIMIT 1),e.active) active
 FROM saved e WHERE e.person_id IN (SELECT value FROM json_each(?))`,term,'$.eligible',term,n,n,people)
 const eligibility=new Map(eligible.map(e=>[key(e.person,e.day),e]))
 const headers=await all<{data:string}>(db,`SELECT c.after_json data,max(r.rowid) FROM changes c
 JOIN revisions r ON r.revision_id=c.revision_id
 WHERE c.kind='day' AND c.resource_id IN (${termDays}) AND r.rowid<=? GROUP BY c.resource_id
 HAVING c.after_json->>'action' IS NOT 'delete' ORDER BY c.after_json->>'date',c.after_json->>'title'`,term,term,n)
 const days:Day[]=headers.map(h=>JSON.parse(h.data))
 const postings=await all<{person:string,total:number}>(db,`SELECT o.person_id person,
 sum(o.amount+coalesce((SELECT sum(a.amount) FROM adjustments a JOIN revisions v ON v.revision_id=a.revision_id
 WHERE a.obligation_id=o.id AND v.rowid<=?),0)) total FROM obligations o JOIN revisions r ON r.revision_id=o.revision_id
 WHERE o.term_id=? AND o.person_id IN (SELECT value FROM json_each(?)) AND r.rowid<=? GROUP BY o.person_id`,n,term,people,n)
 const fines=new Map(postings.map(x=>[x.person,x.total]))
 const archived=await all<{person:string,total:number}>(db,`WITH ledger(person,rev,amount) AS (
   SELECT j.value->>0,j.value->>1,j.value->>2 ${removed})
   SELECT person,sum(amount) total FROM ledger JOIN revisions r ON r.revision_id=rev
   WHERE r.rowid<=? GROUP BY person`,'$.postings',term,n,n)
 for(const x of archived) fines.set(x.person,(fines.get(x.person)??0)+x.total)
 const rows=new Map<string,Row & {version:number}>()
 for(const m of members) rows.set(m.id,{...m,cells:{},fines:fines.get(m.id)??0})
 const byDay=new Map(days.map(d=>[d.id,d]))
 const visible=new Set<string>()
 for(const e of eligible){
   const row=rows.get(e.person),day=byDay.get(e.day)
   if(!row||!day||!e.active) continue
   visible.add(day.id)
   for(const k of day.checkpoints) row.cells[k.id]={value:'unchecked',version:0}
 }
 // SQLite returns the after-image paired with the unique greatest revision rowid.
 const edits=await all<{data:string}>(db,`SELECT c.after_json data,max(r.rowid) FROM changes c INDEXED BY history_people
 JOIN revisions r ON c.revision_id=r.revision_id WHERE r.scope=? AND r.rowid<=? AND c.kind='cell'
 AND c.after_json->>'personId' IN (SELECT value FROM json_each(?)) GROUP BY c.resource_id`,'sheet:'+term,n,people)
 for(const e of edits){
   const {personId,checkpointId,value,version,reason}=JSON.parse(e.data)
   const row=rows.get(personId)
   if(row?.cells[checkpointId]) row.cells[checkpointId]={value,version,reason}
 }
 const list=[...rows.values()]
 return {eligibility,rows,days:byDay,sheet:{revision:n,rows:list,days:days.filter(d=>visible.has(d.id)||d.groups.includes(group)),
   totals:{fines:list.reduce((v,r)=>v+r.fines,0)}}}
}

function detail(e:Entry){
 const b=JSON.parse(e.b),a=JSON.parse(e.a)
 return {id:e.id,time:e.time,actor:e.actor,actorId:e.actorId,source:source(e),
   before:b?.value??b,after:a?.value??a,reason:a?.reason||b?.reason||''}
}
export async function timeline(db:D1Database,term:string,group:string,q:URLSearchParams,cell:boolean){
 checkGroup(group)
 const p=q.get('person'),k=q.get('checkpoint')
 const limit=Number(q.get('limit')||50),cursor=Number(q.get('cursor')||Number.MAX_SAFE_INTEGER)
 if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(cursor)||cursor<1) error(422,'Invalid history page')
 function page<T extends {n:number}>(rows:T[]){
   return {next:rows.length>limit?String(rows[limit-1].n):'',items:rows.slice(0,limit)}
 }
 if(cell){
   if(!p||!k) error(422,'Select a cell')
   const results=await all<Entry>(db,`SELECT ${fields} FROM changes c ${join}
     LEFT JOIN memberships m ON m.term_id=? AND m.person_id=?
     WHERE (m.group_id=? OR c.after_json->>'groupId'=?) AND c.kind='cell' AND c.resource_id=? AND r.scope=? AND r.rowid<? ORDER BY r.rowid DESC LIMIT ?`,
     term,p,group,group,key(p,k),'sheet:'+term,cursor,limit+1)
   const {items,next}=page(results)
   return {entries:items.map(detail),next}
 }
 const day=q.get('day'),editor=q.get('actor'),date=q.get('date'),action=q.get('source')
 // Seek the revision primary key first. Probe the indexed changes for each
 // candidate and stop at the page boundary, even for multi-day revisions.
 const base=` FROM revisions r CROSS JOIN accounts u ON u.id=r.actor
 CROSS JOIN changes c ON c.revision_id=r.revision_id AND c.ordinal=0
 WHERE (r.scope IN (?,?) OR (r.scope IN ('events','billing') AND r.resource_id IN
 (${termDays})) OR (c.kind='term' AND EXISTS(
 SELECT 1 FROM changes t WHERE t.revision_id=r.revision_id AND t.kind='term' AND t.resource_id=?)))
 AND (`
 const cellMatch=`(c.kind='cell' AND EXISTS(SELECT 1 FROM changes x LEFT JOIN memberships m ON m.person_id=x.after_json->>'personId' AND m.term_id=?
 WHERE x.revision_id=r.revision_id AND x.kind='cell' AND (m.group_id=? OR x.after_json->>'groupId'=?)
 AND (? IS NULL OR x.after_json->>'personId'=?) AND (? IS NULL OR x.after_json->>'checkpointId'=?)
 AND (? IS NULL OR x.after_json->>'dayId'=?)))`
 const otherMatch=` OR ((? IS NULL OR c.resource_id=?) AND ? IS NULL AND (
 (c.kind='day' AND ? IS NULL AND ? IN (SELECT value FROM json_each(c.after_json,'$.groups') UNION SELECT value FROM json_each(c.before_json,'$.groups')))
 OR (c.kind='membership' AND (? IS NULL OR c.resource_id=?) AND ? IN (c.before_json->>'group',c.after_json->>'group'))
 OR (c.kind='enroll' AND c.after_json->>'$[0].group'=? AND (? IS NULL OR EXISTS(
 SELECT 1 FROM json_each(c.after_json) j WHERE j.value->>'personId'=?)))
 OR (c.kind='eligibility' AND c.after_json->>'group'=? AND (? IS NULL OR c.after_json->>'personId'=?))
 OR (c.kind='term' AND ? IS NULL))))`
 const query=base+cellMatch+otherMatch
 const args=(person:string|null,checkpoint:string|null,event:string|null)=>[
   ...params(term),term,group,group,person,person,checkpoint,checkpoint,event,event,
   event,event,checkpoint,person,group,person,person,group,group,person,person,group,person,person,person]
 type Version={n:number,id:string,actor:string,actorId:string,time:string,source:string}
 const summary=`SELECT r.rowid n,r.revision_id id,u.name actor,r.actor actorId,r.created_at time,
 CASE WHEN c.kind='cell' THEN c.after_json->>'source' ELSE c.kind END source`
 const current=await first<Version>(db,summary+query+' ORDER BY r.rowid DESC LIMIT 1',...args(null,null,null))
 const results=await all<Version>(db,summary+query+`
 AND r.rowid<? AND (? IS NULL OR ? IN (r.actor,u.name)) AND (? IS NULL OR substr(r.created_at,1,10)=?)
 AND (? IS NULL OR source=?) ORDER BY r.rowid DESC LIMIT ?`,
 ...args(p,k,day),cursor,editor,editor,date,date,action,action,limit+1)
 const {items,next}=page(results)
 const versions=items.map(({n,...v})=>({...v,current:v.id===current?.id}))
 const at=q.get('at')||items[0]?.id||current?.id
 if(!at) error(404,'Unknown version')
 const selected=items.find(e=>e.id===at)??await first<Version>(db,summary+query+' AND r.revision_id=?',...args(null,null,null),at)
 if(!selected) error(404,'Unknown version')
 const {sheet,rows,days}=await projection(db,term,group,selected.n)
 const edits=await all<Entry>(db,`SELECT ${fields} FROM changes c ${join} WHERE r.revision_id=? AND ${scope} ORDER BY c.ordinal`,at,...params(term))
 const changes=edits.flatMap(e=>{
   const a=JSON.parse(e.a),info=detail(e)
   return (Array.isArray(a)?a:[a]).map(item=>{
     const person=item.personId||(e.kind==='membership'?e.resource:'')
     const day=item.dayId||e.resource,checkpoint=item.checkpointId||''
     return {...info,person,day,checkpoint,name:rows.get(person)?.name||item.name||item.title||'',
       kind:days.get(day)?.checkpoints.find(c=>c.id===checkpoint)?.kind||e.kind,
       after:Array.isArray(a)?item:info.after}
   }).filter(item=>e.kind!=='cell'||rows.has(item.person))
 })
 return {sheet,versions,changes,at,next}
}

function price(day:Day,cells:Record<string,Cell>,officer:number){
 const rates=day.rates[officer?'officer':'student']
 const missing=day.checkpoints.filter(c=>cells[c.id]?.value==='unchecked')
 return missing.reduce((total,c)=>total+(day.mode==='check'||c.kind==='UNIFORM'?rates[c.kind]:0),0)
   +(day.mode==='flat'&&missing.some(c=>c.kind!=='UNIFORM')?rates.FLAT:0)
}
type Preview={expires:number,token:string,term:string,group_id:string,target:string,watermark:number,payload:string|null}
export async function preview(db:D1Database,actor:Actor,target:string,term:string,group:string,request:string){
 checkGroup(group)
 await writable(db,term)
 const prior=await first<Preview>(db,'SELECT * FROM restore_previews WHERE actor=? AND request_key=?',actor.id,request)
 if(prior){
   if(prior.term!==term||prior.group_id!==group||prior.expires<=Math.floor(Date.now()/1000)||prior.target!==target||!prior.payload) error(409,'Preview key used')
   return JSON.parse(prior.payload)
 }
 const n=(await first<{n:number}>(db,'SELECT max(rowid) n FROM revisions'))!.n
 const {sheet:old}=await timeline(db,term,group,new URLSearchParams({at:target}),false)
 if(!old) error(404,'Historical sheet unavailable')
 const now=await projection(db,term,group,n)
 const flags=new Set<string>(),affected:DayCheck[]=[]
 let skipped=0,delta=0
 if(now.sheet.days.some(d=>!old.days.some(o=>o.id===d.id))) flags.add('columns')
 if(now.rows.size!==old.rows.length) flags.add('membership')
 for(const d of old.days){
   const day=now.days.get(d.id)
   if(!day||day.checkpoints.length!==d.checkpoints.length||d.checkpoints.some(k=>!day.checkpoints.some(c=>c.id===k.id))) flags.add('columns')
   if(day&&(day.mode!==d.mode||JSON.stringify(day.rates)!==JSON.stringify(d.rates))) flags.add('rates')
 }
 for(const row of old.rows){
   const current=now.rows.get(row.id)
   if(!current||current.version!==row.version){
     flags.add('membership')
     skipped+=Object.keys(row.cells).length
     continue
   }
   const next={...current.cells}
   for(const d of old.days){
     const day=now.days.get(d.id)
     let edited=false
     for(const {id} of d.checkpoints){
       const from=row.cells[id],to=current.cells[id]
       if(!from) continue
       if(!day||!to){flags.add('columns'); skipped++; continue}
       if(from.value===to.value&&(from.reason||'')===(to.reason||'')) continue
       if(!['open','reopened'].includes(day.state)){flags.add('reopen'); skipped++; continue}
       affected.push({...from,person:row.id,checkpoint:id,day:d.id,version:to.version})
       next[id]=from
       edited=true
     }
     if(edited&&day){
       const {officer}=now.eligibility.get(key(row.id,d.id))!
       delta+=price(day,next,officer)-price(day,current.cells,officer)
     }
   }
 }
 const token=crypto.randomUUID()
 const result={token,affected,count:affected.length,skipped,delta,flags:[...flags]}
 await db.batch([
   sql(db,'UPDATE restore_previews SET payload=NULL WHERE expires<=unixepoch() AND payload IS NOT NULL'),
   sql(db,'INSERT INTO restore_previews VALUES(?,?,?,?,?,?,unixepoch()+300,?,?)',
    token,actor.id,target,term,group,n,JSON.stringify(result),request)])
 return result
}

export async function apply(db:D1Database,actor:Actor,target:string,request:string,input:Record<string,unknown>,undo:boolean){
 const reason=label(input.reason,500)
 const token=undo?'':label(input.token)
 const preview=undo?null:await first<Preview>(db,'SELECT * FROM restore_previews WHERE token=? AND actor=? AND target=?',
   token,actor.id,target)??error(409,'Invalid preview')
 const term=preview?.term??label(input.term),group=preview?.group_id??label(input.group)
 checkGroup(group)
 authorize(actor,'check',group)
 const source=undo?'undo':'restore'
 const info={actor:actor.id,scope:'sheet:'+term,key:request,payload:{source,target,term,group,reason,token}}
 const batch:D1PreparedStatement[]=[]
 let checks:DayCheck[]
 if(preview){
   const saved=await replay(db,info)
   if(saved) return saved
   if(!preview.payload) error(409,'Preview already used')
   checks=JSON.parse(preview.payload).affected
   batch.push(guard(db,'EXISTS(SELECT 1 FROM restore_previews WHERE token=? AND payload IS NOT NULL AND expires>unixepoch())',token),
     sql(db,'UPDATE restore_previews SET payload=NULL WHERE token=?',token))
 }else{
   const edits=await all<Entry>(db,`SELECT ${fields} FROM changes c ${join}
     WHERE c.revision_id=? AND c.kind='cell' AND r.actor=? AND r.scope=?`,target,actor.id,info.scope)
   if(!edits.length||edits.some(e=>JSON.parse(e.a).source!=='manual')) error(403,'Only own manual checks allowed')
   checks=edits.map(e=>{
     const b=JSON.parse(e.b),a=JSON.parse(e.a)
     authorize(actor,'check',a.groupId)
     return {day:a.dayId,person:a.personId,checkpoint:a.checkpointId,version:a.version,value:b.value,reason:b.reason}
   })
   const membership=`(SELECT count(*) FROM memberships m JOIN json_each(?) j ON m.person_id=j.value->>'person'
      WHERE m.term_id=? AND m.group_id=?)=?`
   const args=[JSON.stringify(checks),term,group,checks.length]
   if(!await first(db,'SELECT 1 WHERE '+membership,...args)) error(403,'Group changed')
   const saved=await replay(db,info)
   if(saved) return saved
   batch.push(guard(db,membership,...args))
 }
 if(!checks.length) error(409,'No eligible changes')
 const {changes,build}=await prepareChecks(db,actor,checks,source)
 changes.push({kind:source,id:target,before:null,after:{source,reason,revisionId:target,count:checks.length,group}})
 return record(db,{...info,changes,id:target,version:Math.max(...checks.map(c=>c.version))+1},revision=>[
   ...batch,...build(revision),
   preview?guard(db,'(SELECT max(rowid) FROM revisions WHERE revision_id<>?)=?',revision,preview.watermark)
     :guard(db,`(SELECT revision_id FROM revisions WHERE actor=? AND scope=? AND revision_id<>?
       ORDER BY rowid DESC LIMIT 1)=?`,actor.id,info.scope,revision,target)
 ])
}
