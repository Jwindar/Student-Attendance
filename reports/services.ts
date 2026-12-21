import {all,error} from '../core/services'
import {term} from '../terms/services'
import {groups} from '../events/models'

const zero=()=>({opening:0,charges:0,adjustments:0,paid:0,credit:0,transferred:0,due:0,collected:0})
export type Amounts=ReturnType<typeof zero>
type Person=Amounts & {id:string,name:string,number:string,group:string,summaryOnly:boolean}

function sum(rows:Person[]){
 const result=zero()
 for(const row of rows)
   for(const key of Object.keys(result) as (keyof Amounts)[]) result[key]+=row[key]
 return result
}

// Keep assessments frozen at each handoff. Recompute paid through that handoff
// from still-active allocations, so reversing old cash follows the debt through
// every later transfer without reopening collectible balances in former terms.
const statement=`WITH RECURSIVE ancestors(obligation_id,term_id) AS (
 SELECT obligation_id,from_term_id FROM carry_links WHERE to_term_id=?
 UNION ALL
 SELECT l.obligation_id,l.from_term_id FROM ancestors a
 JOIN carry_links l ON l.obligation_id=a.obligation_id AND l.to_term_id=a.term_id
), prior AS (
 SELECT a.obligation_id,sum(a.amount) paid FROM ancestors h
 JOIN allocations a ON a.obligation_id=h.obligation_id
 JOIN receipts r ON r.id=a.receipt_id AND r.term_id=h.term_id
 WHERE NOT EXISTS(SELECT 1 FROM reversals v WHERE v.receipt_id=r.id)
 GROUP BY a.obligation_id
), items AS (
 SELECT o.id,o.person_id,o.group_id,0 opening,o.amount charges,o.amount baseline,0 prior_paid
 FROM obligations o JOIN days d ON d.id=o.day_id WHERE o.term_id=? AND d.state='finalized'
 UNION ALL
 SELECT o.id,o.person_id,o.group_id,l.total-coalesce(b.paid,0),0,l.total,coalesce(b.paid,0)
 FROM carry_links l JOIN obligations o ON o.id=l.obligation_id
 LEFT JOIN prior b ON b.obligation_id=o.id WHERE l.to_term_id=?
), cash AS (
 SELECT a.obligation_id,sum(a.amount) paid FROM receipts r
 JOIN allocations a ON a.receipt_id=r.id
 WHERE r.term_id=? AND NOT EXISTS(SELECT 1 FROM reversals v WHERE v.receipt_id=r.id)
 GROUP BY a.obligation_id
), entries AS (
 SELECT i.*,coalesce(l.total-i.prior_paid-coalesce(c.paid,0),0) transferred,
   coalesce(l.total,p.total)-i.baseline adjustments,coalesce(c.paid,0) paid
 FROM items i JOIN posted p ON p.id=i.id
 LEFT JOIN carry_links l ON l.obligation_id=i.id AND l.from_term_id=?
 LEFT JOIN cash c ON c.obligation_id=i.id
 WHERE ?='[]' OR i.group_id IN (SELECT value FROM json_each(?))
), amounts AS (
 SELECT person_id,min(group_id) fallback,sum(opening) opening,sum(charges) charges,
 sum(adjustments) adjustments,sum(paid) paid,
 sum(max(paid-opening-charges-adjustments,0)) credit,
 sum(transferred) transferred,sum(max(opening+charges+adjustments-paid-transferred,0)) due
 FROM entries GROUP BY person_id
), population AS (
 SELECT person_id FROM memberships WHERE term_id=? UNION SELECT person_id FROM amounts
)
SELECT x.person_id id,coalesce(m.number,c.number) number,coalesce(m.name,c.name) name,coalesce(m.group_id,a.fallback) AS "group",
 m.person_id IS NULL summaryOnly,coalesce(a.opening,0) opening,coalesce(a.charges,0) charges,
 coalesce(a.adjustments,0) adjustments,coalesce(a.paid,0) paid,coalesce(a.credit,0) credit,
 coalesce(a.transferred,0) transferred,coalesce(a.due,0) due,coalesce(a.paid,0) collected
FROM population x LEFT JOIN carried_people c ON c.term_id=? AND c.person_id=x.person_id
LEFT JOIN memberships m ON m.term_id=? AND m.person_id=x.person_id
LEFT JOIN amounts a ON a.person_id=x.person_id
WHERE (?='[]' OR coalesce(m.group_id,a.fallback) IN (SELECT value FROM json_each(?)))
 AND (?='' OR coalesce(m.group_id,a.fallback)=?)
ORDER BY summaryOnly,"group",name,id`

export async function summary(db:D1Database,termId:string,allowedGroups:string[]=[],group?:string){
 const restricted=allowedGroups.length>0&&allowedGroups.length<groups.length
 if(restricted&&(!group||!allowedGroups.includes(group))) error(403,'Group required')
 if(group!==undefined&&!groups.includes(group)) error(422,'Invalid group')
 await term(db,termId)
 const scope=JSON.stringify(restricted?allowedGroups:[]),filter=group??''
 const data=await all<Omit<Person,'summaryOnly'>&{summaryOnly:number}>(db,statement,
   termId,termId,termId,termId,termId,scope,scope,termId,termId,termId,scope,scope,filter,filter)
 const rows=data.map(row=>({...row,summaryOnly:!!row.summaryOnly}))
 return {rows,groups:(group?[group]:groups).map(group=>({group,...sum(rows.filter(r=>r.group===group))})),
   totals:sum(rows)}
}
