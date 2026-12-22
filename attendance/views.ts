import type {Env} from '../core/models'
import {all,error,first,sql} from '../core/services'
import {authorize,user,type Actor} from '../accounts/services'
import {groups} from '../events/models'
import {daysStatement,object,parseDays,type StoredDay} from '../events/services'
import {save_checks} from './services'
import {finesStatement,toFinesMap} from './amounts'
import type {Cell,Check,Row} from './models'

type Entry=Cell & {id:string,checkpoint:string,day:string}
const fields=`e.person_id id,k.id checkpoint,e.day_id day,
 coalesce(c.value,'unchecked') value,coalesce(c.version,0) version,c.reason`
const visible=`WHERE m.term_id=? AND m.group_id=? AND e.active=1
 AND (?='[]' OR e.group_id IN (SELECT value FROM json_each(?)))`
function cell(entry:Entry):Cell{
 const {value,version,reason}=entry
 return reason?{value,version,reason}:{value,version}
}

export async function sheet(db:D1Database,actor:Actor,id:string,group:string,since=0){
 authorize(actor,'read',group)
 if(!groups.includes(group)||!Number.isSafeInteger(since)||since<0) error(422,'Invalid sheet query')
 const [termRes,revRes]=await db.batch([
   sql(db,'SELECT 1 FROM terms WHERE id=?',id),
   sql(db,'SELECT coalesce(max(rowid),0) n FROM revisions')
 ])
 if(!termRes.results.length) error(404,'Unknown term')
 const permissions=JSON.stringify(actor.groups)
 const params=[id,group,permissions,permissions]
 // Read the high water mark first. A concurrent edit can repeat on the next poll but cannot be lost.
 const revision=(revRes.results[0] as {n:number}).n
 if(since && since===revision) return {revision,unchanged:true}
 if(since && since<revision){
   const refresh=await first(db,`SELECT 1 FROM revisions WHERE rowid>? AND rowid<=?
     AND (scope<>? OR revision_id IN (SELECT revision_id FROM adjustments)) LIMIT 1`,
     since,revision,'sheet:'+id)
   if(!refresh){
     const edits=await all<Entry>(db,`SELECT ${fields} FROM revisions r
       CROSS JOIN cells c INDEXED BY cells_revision ON c.revision_id=r.revision_id
       JOIN eligibility e ON e.id=c.eligibility_id JOIN checkpoints k ON k.id=c.checkpoint_id
       JOIN memberships m ON m.term_id=e.term_id AND m.person_id=e.person_id
       ${visible} AND r.rowid>? AND r.rowid<=?`,...params,since,revision)
     const byId=new Map<string,Pick<Row,'id'|'cells'>>()
     for(const e of edits){
       if(!byId.has(e.id)) byId.set(e.id,{id:e.id,cells:{}})
       byId.get(e.id)!.cells[e.checkpoint]=cell(e)
     }
     return {revision,partial:true,rows:[...byId.values()]}
   }
 }
 const [daysRes,membersRes,entriesRes,finesRes]=await db.batch([
   daysStatement(db,id),
   sql(db,`SELECT m.person_id id,m.name,m.number FROM memberships m
     WHERE m.term_id=? AND m.group_id=? ORDER BY m.name,m.number`,id,group),
   sql(db,`SELECT ${fields} FROM memberships m
     JOIN eligibility e ON m.term_id=e.term_id AND m.person_id=e.person_id
     JOIN checkpoints k ON k.day_id=e.day_id
     LEFT JOIN cells c ON c.eligibility_id=e.id AND c.checkpoint_id=k.id ${visible}`,...params),
   finesStatement(db,id,actor.groups)
 ])
 const headers=parseDays(daysRes.results as StoredDay[])
 const members=membersRes.results as Pick<Row,'id'|'name'|'number'>[]
 const entries=entriesRes.results as Entry[]
 const amounts=toFinesMap(finesRes.results as {person_id:string,total:number}[])
 const rows:Row[]=members.map(m=>({...m,cells:{},fines:amounts.get(m.id)??0}))
 const byId=new Map(rows.map(r=>[r.id,r]))
 const historical=new Set<string>()
 for(const e of entries){
   const row=byId.get(e.id)
   if(row) row.cells[e.checkpoint]=cell(e)
   historical.add(e.day)
 }
 return {revision,days:headers.filter(d=>d.groups.includes(group)||historical.has(d.id)),
   rows,totals:{fines:rows.reduce((sum,r)=>sum+r.fines,0)}}
}

export async function attendance(req:Request,env:Env,path:string){
 const actor=await user(req,env)
 const [,resource,id,,group]=path.split('/')
 if(resource==='terms'&&req.method==='GET')
   return sheet(env.DB,actor,id,group,Number(new URL(req.url).searchParams.get('since')))
 if(resource==='days'&&req.method==='POST')
   return save_checks(env.DB,actor,id,object(await req.json()).checks as Check[],req.headers.get('Idempotency-Key')??'')
 error(404,'Unknown route')
}
