import {all,digest,error,first,sql} from '../core/services'
import {term} from '../terms/services'
import {clean} from '../rosters/names'
import type {Share} from './models'

function unavailable():never {error(404,'Shared result unavailable')}

export async function projection(db:D1Database,t:string,mode:Share['mode'],payments:boolean,person:string|null|undefined){
 const {year,semester}=await term(db,t)
 const base={mode,term:year+' · '+semester}
 // Only the admin preview explicitly passes null to select an example.
 if(mode==='lookup'&&person===undefined)return base
 if(person==='')unavailable()
 const members=await all<{person_id:string,name:string,group_id:string}>(db,`SELECT person_id,name,group_id
  FROM memberships WHERE term_id=? ${person?'AND person_id=?':''} ORDER BY group_id,name,person_id
  ${mode==='lookup'?'LIMIT 1':''}`,t,...(person?[person]:[]))
 const selected=mode==='lookup'?members[0]?.person_id:null
 if(person&&!selected)unavailable()
 if(mode==='lookup'&&!selected)return {...base,headers:[],rows:[],absences:[]}
 const args=selected?[t,selected]:[t]
 const columns=await all<{id:string,day_id:string,date:string,title:string,kind:string}>(db,`SELECT k.id,d.id day_id,d.date,d.title,k.kind
  FROM days d JOIN checkpoints k ON d.id=k.day_id WHERE d.term_id=? AND d.state='finalized'
  ${selected?'AND EXISTS(SELECT 1 FROM eligibility WHERE day_id=d.id AND active=1 AND person_id=?)':''}
  ORDER BY d.date,d.title,k.kind`,...args)
 const checks=await all<{person_id:string,id:string,value:string}>(db,`SELECT e.person_id,k.id,coalesce(c.value,'unchecked') value
  FROM eligibility e JOIN days d ON d.id=e.day_id JOIN checkpoints k ON k.day_id=e.day_id
  LEFT JOIN cells c ON c.eligibility_id=e.id AND c.checkpoint_id=k.id
  WHERE e.term_id=? AND d.state='finalized' AND e.active=1 ${selected?'AND e.person_id=?':''}`,...args)
 const values=new Map(checks.map(c=>[c.person_id+':'+c.id,c.value]))
 // Only allocations collected here against debts originating here are public.
 const totals=await all<{person_id:string,fines:number,paid:number,due:number}>(db,`SELECT person_id,sum(total) fines,
  sum(local_paid) paid,sum(CASE WHEN collectible THEN max(0,total-local_paid) ELSE 0 END) due FROM (
   SELECT p.person_id,p.total,p.collection_term_id=p.term_id collectible,coalesce((SELECT sum(a.amount) FROM allocations a
    JOIN receipts r ON r.id=a.receipt_id WHERE a.obligation_id=p.id AND r.term_id=p.term_id
    AND NOT EXISTS(SELECT 1 FROM reversals WHERE receipt_id=r.id)),0) local_paid
   FROM posted p JOIN days d ON d.id=p.day_id WHERE p.term_id=? AND d.state='finalized' ${selected?'AND p.person_id=?':''}
  ) GROUP BY person_id`,...args)
 const money=new Map(totals.map(row=>[row.person_id,row]))
 let absences:{date:string,title:string,missed:string[],fee:number}[]|undefined
 if(selected){
  const feeRows=await all<{id:string,fee:number}>(db,`SELECT d.id,sum(p.total) fee
   FROM posted p JOIN days d ON d.id=p.day_id
   WHERE p.term_id=? AND d.state='finalized' AND p.person_id=?
   GROUP BY d.id`,t,selected)
  const fees=new Map(feeRows.map(r=>[r.id,r.fee]))
  const byDay=new Map<string,{date:string,title:string,missed:string[],fee:number}>()
  for(const k of columns){
   let entry=byDay.get(k.day_id)
   if(!entry){entry={date:k.date,title:k.title,missed:[],fee:fees.get(k.day_id)??0};byDay.set(k.day_id,entry)}
   if((values.get(selected+':'+k.id)??'unchecked')==='unchecked')entry.missed.push(k.kind)
  }
  absences=[...byDay.values()].filter(a=>a.missed.length>0||a.fee>0)
 }
 return {...base,headers:columns.map(k=>[k.date,k.title,k.kind].join(' · ')),
  rows:members.map(({person_id,name,group_id})=>{
   const row=money.get(person_id)
   return {name,group:group_id,checks:columns.map(k=>values.get(person_id+':'+k.id)??'—'),
    fines:row?.fines??0,...(payments?{paid:row?.paid??0,due:row?.due??0}:{})}
  }),...(absences!==undefined?{absences}:{})}
}

export async function publicView(req:Request,db:D1Database,token:string,lookup:boolean){
 if(new URL(req.url).search||req.method!==(lookup?'POST':'GET'))unavailable()
 const hash=await digest(token)
 const share=await first<Share>(db,'SELECT * FROM shares WHERE digest=? AND active=1',hash)
 if(!share||lookup&&share.mode!=='lookup')unavailable()
 const {term_id:t,mode,payments}=share
 let person:string|undefined
 if(lookup){
  const data=await req.json<Record<string,unknown>>().catch(unavailable)
  const number=typeof data?.number==='string'?data.number.trim():''
  const surname=typeof data?.surname==='string'?clean(data.surname):''
  if(!number||number.length>128||!surname||surname.length>128)unavailable()
  const now=Date.now(),ip=req.headers.get('CF-Connecting-IP')
  await sql(db,'DELETE FROM lookup_limits WHERE expires<=?',now).run()
  for(const [key,max] of [[[share.id,ip,number],10],[[share.id,ip],100]] as const){
   const limit=await first<{attempts:number}>(db,`INSERT INTO lookup_limits VALUES (?,?,1)
    ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts`,await digest(key),now+60000)
   if(!limit||limit.attempts>max)error(429,'Too many attempts. Retry in a minute.')
  }
  const match=await first<{person_id:string,surname:string}>(db,`SELECT m.person_id,m.surname FROM memberships m
   WHERE m.term_id=? AND m.number=?`,t,number)
  if(!match||clean(match.surname).toLowerCase()!==surname.toLowerCase())unavailable()
  person=match.person_id
 }
 return projection(db,t,mode,!!payments,person)
}
