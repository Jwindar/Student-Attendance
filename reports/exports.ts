import {all} from '../core/services'
import {term} from '../terms/services'
import {days} from '../events/services'
import {fines} from '../attendance/amounts'
import {summary,type Amounts} from './services'

type Row=(string|number)[]
type Page={offset:number,limit:number}

function pesos(a:Amounts){
 return [a.opening,a.charges,a.adjustments,a.paid,a.credit,a.transferred,a.due,a.collected].map(n=>n/100)
}

export async function summaryExport(db:D1Database,id:string,scope:string[],group:string|undefined,{offset,limit}:Page){
 const data=await summary(db,id,scope,group)
 const rows:Row[]=[['Student','Group','Opening','Fines','Adjustments','Paid','Credit','Transferred','Due','Collected']]
 for(const p of data.rows.slice(offset,offset+limit)){
   rows.push([p.name,p.group+(p.summaryOnly?' · Summary only':''),...pesos(p)])
 }
 const next=offset+limit<data.rows.length?offset+limit:null
 if(next===null){
   if(!group) for(const g of data.groups) rows.push(['Subtotal',g.group,...pesos(g)])
   rows.push([group?'Group total':'Department total',group??'',...pesos(data.totals)])
 }
 return {rows,next}
}

export async function attendanceExport(db:D1Database,id:string,scope:string[],group:string,{offset,limit}:Page){
 await term(db,id)
 const allowed=JSON.stringify(scope)
 const [members,headers,historical,amounts]=await Promise.all([
   all<{id:string,name:string}>(db,`SELECT person_id id,name FROM memberships
     WHERE term_id=? AND group_id=? ORDER BY name,person_id`,id,group),
   days(db,id),
   all<{day_id:string}>(db,`SELECT DISTINCT e.day_id FROM memberships m JOIN eligibility e
     ON m.term_id=e.term_id AND m.person_id=e.person_id
     WHERE m.term_id=? AND m.group_id=? AND e.active=1
     AND (?='[]' OR e.group_id IN (SELECT value FROM json_each(?)))`,id,group,allowed,allowed),
   fines(db,id,scope)
 ])
 const seen=new Set(historical.map(h=>h.day_id))
 const columns=headers.filter(d=>d.groups.includes(group)||seen.has(d.id))
   .flatMap(d=>d.checkpoints.map(c=>({id:c.id,label:[d.date,d.title,c.kind].join(' ')})))
 const page=members.slice(offset,offset+limit)
 const cells=await all<{person_id:string,checkpoint:string,value:string}>(db,`
   SELECT e.person_id,k.id checkpoint,coalesce(c.value,'unchecked') value
   FROM eligibility e JOIN checkpoints k ON k.day_id=e.day_id
   LEFT JOIN cells c ON c.eligibility_id=e.id AND c.checkpoint_id=k.id
   WHERE e.term_id=? AND e.active=1 AND e.person_id IN (SELECT value FROM json_each(?))
   AND (?='[]' OR e.group_id IN (SELECT value FROM json_each(?)))`,
   id,JSON.stringify(page.map(m=>m.id)),allowed,allowed)
 const values=new Map(cells.map(c=>[c.person_id+':'+c.checkpoint,c.value]))
 const rows:Row[]=[['Student',...columns.map(c=>c.label),'Fines']]
 for(const m of page) rows.push([m.name,...columns.map(c=>values.get(m.id+':'+c.id)??''),(amounts.get(m.id)??0)/100])
 const next=offset+limit<members.length?offset+limit:null
 if(next===null) rows.push(['Total',...columns.map(()=>''),members.reduce((n,m)=>n+(amounts.get(m.id)??0),0)/100])
 return {rows,next}
}
