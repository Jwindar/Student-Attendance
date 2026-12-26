import {all,digest,error,first,sql} from '../core/services'
import {term} from '../terms/services'
import {clean} from '../rosters/names'
import {APPEAL_WINDOW_MS,MAX_APPEALS_PER_EVENT} from '../appeals/services'
import type {Share} from './models'

function unavailable():never {error(404,'Shared result unavailable')}

export async function projection(db:D1Database,t:string,mode:Share['mode'],payments:boolean,person:string|null|undefined){
 const {year,semester,state}=await term(db,t)
 const base={mode,term:year+' · '+semester}
 // Only the admin preview explicitly passes null to select an example.
 if(mode==='lookup'&&person===undefined)return base
 if(person==='')unavailable()
 const members=await all<{person_id:string,name:string,group_id:string}>(db,`SELECT person_id,name,group_id
  FROM memberships WHERE term_id=? ${person?'AND person_id=?':''} ORDER BY group_id,name,person_id
  ${mode==='lookup'?'LIMIT 1':''}`,t,...(person?[person]:[]))
 const selected=mode==='lookup'?members[0]?.person_id:null
 if(person&&!selected)unavailable()
 if(mode==='lookup'&&!selected)return {...base,headers:[],rows:[],absences:[],appeals:[]}
 const args=selected?[t,selected]:[t]
 const stmts=[
  sql(db,`SELECT k.id,d.id day_id,d.date,d.title,d.finalized_at,k.kind
   FROM days d JOIN checkpoints k ON d.id=k.day_id WHERE d.term_id=? AND d.state='finalized'
   ${selected?'AND EXISTS(SELECT 1 FROM eligibility WHERE day_id=d.id AND active=1 AND person_id=?)':''}
   ORDER BY d.date,d.title,k.kind`,...args),
  sql(db,`SELECT e.person_id,k.id,coalesce(c.value,'unchecked') value
   FROM eligibility e JOIN days d ON d.id=e.day_id JOIN checkpoints k ON k.day_id=e.day_id
   LEFT JOIN cells c ON c.eligibility_id=e.id AND c.checkpoint_id=k.id
   WHERE e.term_id=? AND d.state='finalized' AND e.active=1 ${selected?'AND e.person_id=?':''}`,...args),
  // Only allocations collected here against debts originating here are public.
  sql(db,`SELECT person_id,sum(total) fines,
   sum(local_paid) paid,sum(CASE WHEN collectible THEN max(0,total-local_paid) ELSE 0 END) due FROM (
    SELECT p.person_id,p.total,p.collection_term_id=p.term_id collectible,coalesce((SELECT sum(a.amount) FROM allocations a
     JOIN receipts r ON r.id=a.receipt_id WHERE a.obligation_id=p.id AND r.term_id=p.term_id
     AND NOT EXISTS(SELECT 1 FROM reversals WHERE receipt_id=r.id)),0) local_paid
    FROM posted p JOIN days d ON d.id=p.day_id WHERE p.term_id=? AND d.state='finalized' ${selected?'AND p.person_id=?':''}
   ) GROUP BY person_id`,...args),
  ...(selected?[
   sql(db,`SELECT d.id,sum(p.total) fee
    FROM posted p JOIN days d ON d.id=p.day_id
    WHERE p.term_id=? AND d.state='finalized' AND p.person_id=?
    GROUP BY d.id`,t,selected),
   sql(db,`SELECT a.id,a.day_id,d.title,d.date,a.status,a.note,a.created_at,a.reviewed_at,a.remarks,a.approved_checkpoints
    FROM appeals a JOIN days d ON d.id=a.day_id
    WHERE a.term_id=? AND a.person_id=? ORDER BY a.created_at DESC`,t,selected)
  ]:[])
 ]
 const batch=await db.batch(stmts)
 const columns=batch[0].results as {id:string,day_id:string,date:string,title:string,finalized_at:number|null,kind:string}[]
 const checks=batch[1].results as {person_id:string,id:string,value:string}[]
 const values=new Map(checks.map(c=>[c.person_id+':'+c.id,c.value]))
 const totals=batch[2].results as {person_id:string,fines:number,paid:number,due:number}[]
 const money=new Map(totals.map(row=>[row.person_id,row]))
 let absences:{dayId:string,date:string,title:string,missed:string[],fee:number,appealOpen:boolean,appealPending:boolean,appealSubmitted:boolean,appealDeadline:number|null}[]|undefined
 let appeals:{id:string,dayId:string,title:string,date:string,status:string,note:string,createdAt:number,reviewedAt:number|null,remarks:string,approvedCheckpoints:string[]}[]|undefined
 if(selected){
  const feeRows=batch[3].results as {id:string,fee:number}[]
  const appealRows=batch[4].results as {id:string,day_id:string,title:string,date:string,status:string,note:string,created_at:number,reviewed_at:number|null,remarks:string,approved_checkpoints:string}[]
  const fees=new Map(feeRows.map(r=>[r.id,r.fee]))
  appeals=appealRows.map(a=>{
   let approvedCheckpoints:string[]=[]
   try{ const p=JSON.parse(a.approved_checkpoints); if(Array.isArray(p)) approvedCheckpoints=p }catch{}
   return {id:a.id,dayId:a.day_id,title:a.title,date:a.date,status:a.status,note:a.note,
    createdAt:a.created_at,reviewedAt:a.reviewed_at,remarks:a.remarks,approvedCheckpoints}
  })
  const pendingByDay=new Set(appeals.filter(a=>a.status==='pending').map(a=>a.dayId))
  const countByDay=new Map<string,number>()
  for(const a of appeals) countByDay.set(a.dayId,(countByDay.get(a.dayId)??0)+1)
  const now=Date.now()
  const byDay=new Map<string,{dayId:string,date:string,title:string,finalizedAt:number|null,missed:string[],fee:number}>()
  for(const k of columns){
   let entry=byDay.get(k.day_id)
   if(!entry){entry={dayId:k.day_id,date:k.date,title:k.title,finalizedAt:k.finalized_at,missed:[],fee:fees.get(k.day_id)??0};byDay.set(k.day_id,entry)}
   if((values.get(selected+':'+k.id)??'unchecked')==='unchecked')entry.missed.push(k.kind)
  }
  absences=[...byDay.values()].filter(a=>a.missed.length>0||a.fee>0).map(a=>{
   const appealDeadline=a.finalizedAt!=null?a.finalizedAt+APPEAL_WINDOW_MS:null
   const appealPending=pendingByDay.has(a.dayId)
   const appealSubmitted=(countByDay.get(a.dayId)??0)>0
   const appealOpen=state==='open'&&a.missed.length>0&&appealDeadline!=null&&now<=appealDeadline&&!appealSubmitted
   return {dayId:a.dayId,date:a.date,title:a.title,missed:a.missed,fee:a.fee,appealOpen,appealPending,appealSubmitted,appealDeadline}
  })
 }
 return {...base,headers:columns.map(k=>[k.date,k.title,k.kind].join(' · ')),
  rows:members.map(({person_id,name,group_id})=>{
   const row=money.get(person_id)
   return {name,group:group_id,checks:columns.map(k=>values.get(person_id+':'+k.id)??'—'),
    fines:row?.fines??0,...(payments?{paid:row?.paid??0,due:row?.due??0}:{})}
  }),...(absences!==undefined?{absences,appeals}:{})}
}

export async function resolveLookupShare(db:D1Database,token?:string){
 if(token!==undefined){
  const share=await first<Share>(db,'SELECT * FROM shares WHERE digest=? AND active=1',await digest(token))
  return share&&share.mode==='lookup'?share:null
 }
 return first<Share>(db,`SELECT s.* FROM shares s JOIN terms t ON t.id=s.term_id
  WHERE s.mode='lookup' AND s.active=1
   AND (t.active=1 OR NOT EXISTS(SELECT 1 FROM terms WHERE active=1))
  ORDER BY t.year DESC,t.semester DESC LIMIT 1`)
}

export async function publicView(req:Request,db:D1Database,token:string|undefined,lookup:boolean){
 if(new URL(req.url).search||req.method!==(lookup?'POST':'GET'))unavailable()
 let share:Share|null
 if(token!==undefined){
  share=await first<Share>(db,'SELECT * FROM shares WHERE digest=? AND active=1',await digest(token))
  if(!share||lookup&&share.mode!=='lookup')unavailable()
 }else{
  share=await resolveLookupShare(db)
  if(!share)unavailable()
 }
 const {term_id:t,mode,payments}=share
 let person:string|undefined
 if(lookup){
  const data=await req.json<Record<string,unknown>>().catch(unavailable)
  const number=typeof data?.number==='string'?data.number.trim():''
  const surname=typeof data?.surname==='string'?clean(data.surname):''
  if(!number||number.length>128||!surname||surname.length>128)unavailable()
  const now=Date.now(),ip=req.headers.get('CF-Connecting-IP')
  const limits=[[[share.id,ip,number],10],[[share.id,ip],100]] as const
  const keys=await Promise.all(limits.map(([key])=>digest(key)))
  const results=await db.batch([
   sql(db,'DELETE FROM lookup_limits WHERE expires<=?',now),
   ...keys.map(k=>sql(db,`INSERT INTO lookup_limits VALUES (?,?,1)
    ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts`,k,now+60000))
  ])
  for(let i=0;i<limits.length;i++){
   const limit=results[i+1].results[0] as {attempts:number}|undefined
   if(!limit||limit.attempts>limits[i][1])error(429,'Too many attempts. Retry in a minute.')
  }
  const match=await first<{person_id:string,surname:string}>(db,`SELECT m.person_id,m.surname FROM memberships m
   WHERE m.term_id=? AND m.number=?`,t,number)
  if(!match||clean(match.surname).toLowerCase()!==surname.toLowerCase())unavailable()
  person=match.person_id
 }
 return projection(db,t,mode,!!payments,person)
}
