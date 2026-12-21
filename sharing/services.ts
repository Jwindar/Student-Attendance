import {all,digest,error,first,sql} from '../core/services'
import {term} from '../terms/services'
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
 if(mode==='lookup'&&!selected)return {...base,headers:[],rows:[]}
 const args=selected?[t,selected]:[t]
 const columns=await all<{id:string,date:string,title:string,kind:string}>(db,`SELECT k.id,d.date,d.title,k.kind
  FROM days d JOIN checkpoints k ON d.id=k.day_id WHERE d.term_id=? AND d.state!='draft'
  ${selected?'AND EXISTS(SELECT 1 FROM eligibility WHERE day_id=d.id AND active=1 AND person_id=?)':''}
  ORDER BY d.date,d.title,k.kind`,...args)
 const checks=await all<{person_id:string,id:string,value:string}>(db,`SELECT e.person_id,k.id,coalesce(c.value,'unchecked') value
  FROM eligibility e JOIN checkpoints k ON k.day_id=e.day_id
  LEFT JOIN cells c ON c.eligibility_id=e.id AND c.checkpoint_id=k.id
  WHERE e.term_id=? AND e.active=1 ${selected?'AND e.person_id=?':''}`,...args)
 const values=new Map(checks.map(c=>[c.person_id+':'+c.id,c.value]))
 // Only allocations collected here against debts originating here are public.
 const totals=await all<{person_id:string,fines:number,paid:number,due:number}>(db,`SELECT person_id,sum(total) fines,
  sum(local_paid) paid,sum(max(0,total-local_paid)) due FROM (
   SELECT p.person_id,p.total,coalesce((SELECT sum(a.amount) FROM allocations a
    JOIN receipts r ON r.id=a.receipt_id WHERE a.obligation_id=p.id AND r.term_id=p.term_id
    AND NOT EXISTS(SELECT 1 FROM reversals WHERE receipt_id=r.id)),0) local_paid
   FROM posted p WHERE p.term_id=? ${selected?'AND p.person_id=?':''}
  ) GROUP BY person_id`,...args)
 const money=new Map(totals.map(row=>[row.person_id,row]))
 return {...base,headers:columns.map(k=>[k.date,k.title,k.kind].join(' · ')),
  rows:members.map(({person_id,name,group_id})=>{
   const row=money.get(person_id)
   return {name,group:group_id,checks:columns.map(k=>values.get(person_id+':'+k.id)??'—'),
    fines:row?.fines??0,...(payments?{paid:row?.paid??0,due:row?.due??0}:{})}
  })}
}

export async function publicView(req:Request,db:D1Database,token:string,lookup:boolean){
 if(new URL(req.url).search||req.method!==(lookup?'POST':'GET'))unavailable()
 const hash=await digest(token)
 const share=await first<Share>(db,'SELECT * FROM shares WHERE digest=? AND active=1',hash)
 if(!share||lookup&&share.mode!=='lookup')unavailable()
 const {term_id:t,mode,payments}=share
 let person:string|undefined
 if(lookup){
  const now=Date.now()
  await sql(db,'DELETE FROM lookup_limits WHERE expires<=?',now).run()
  const bucket=await digest([share.id,req.headers.get('CF-Connecting-IP')])
  const limit=await first<{attempts:number}>(db,`INSERT INTO lookup_limits VALUES (?,?,1)
   ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts`,bucket,now+60000)
  if(!limit||limit.attempts>10)error(429,'Too many attempts. Retry in a minute.')
  const data=await req.json<Record<string,unknown>>().catch(unavailable)
  if(typeof data?.number!=='string'||typeof data.code!=='string'||Object.keys(data).length!==2)unavailable()
  person=(await first<{person_id:string}>(db,`SELECT c.person_id FROM people p JOIN lookup_codes c ON c.person_id=p.id
   WHERE c.term_id=? AND p.number=? AND c.digest=?`,t,data.number,await digest(data.code)))?.person_id
  if(!person)unavailable()
 }
 return projection(db,t,mode,!!payments,person)
}
