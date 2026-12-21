import type {Actor} from '../accounts/models'
import {authorize,accessGuard} from '../accounts/services'
import {all,digest,first,error,guard,sql} from '../core/services'
import {writeGuard} from '../terms/services'
import type {Allocation,Ledger} from './models'

// Include moved obligations backing old receipts in the version. Only current
// ownership contributes to the collectible balance.
const portfolio=`SELECT coalesce(sum(max(remaining,0)),0) due,
 coalesce(sum(max(-remaining,0)),0) credit,
 json_group_array(json_array(id,version,collection_term_id,outstanding)) stamp
 FROM (
   SELECT id,version,collection_term_id,outstanding,
     CASE WHEN collection_term_id=? THEN outstanding ELSE 0 END remaining
   FROM balances WHERE (collection_term_id=? AND person_id=?) OR id IN
     (SELECT a.obligation_id FROM receipts r JOIN allocations a ON a.receipt_id=r.id
      WHERE r.term_id=? AND r.person_id=?)
   ORDER BY id
 )`
const groups=`SELECT group_id FROM memberships WHERE term_id=? AND person_id=?
 UNION SELECT group_id FROM obligations WHERE collection_term_id=? AND person_id=?
 UNION SELECT o.group_id FROM receipts r JOIN allocations a ON a.receipt_id=r.id
 JOIN obligations o ON o.id=a.obligation_id WHERE r.term_id=? AND r.person_id=?`

export async function ledger(db:D1Database,actor:Actor,{term,person}:Ledger){
 const scope=await all<{group_id:string}>(db,groups,term,person,term,person,term,person)
 if(!scope.length) error(404,'No account for this term')
 for(const row of scope) authorize(actor,'finance',row.group_id)
 const params=[term,term,person,term,person]
 const {due,credit,stamp}=(await first<{due:number,credit:number,stamp:string}>(db,portfolio,...params))!
 const version=await digest({term,person,stamp})
 function locks(){
   return [
    accessGuard(db,actor),writeGuard(db,term),
    guard(db,`NOT EXISTS(SELECT 1 FROM (`+groups+`) WHERE group_id NOT IN
     (SELECT value FROM json_each(?)))`,term,person,term,person,term,person,JSON.stringify(scope.map(row=>row.group_id))),
    guard(db,`EXISTS(SELECT 1 FROM (`+portfolio+`) WHERE stamp=?)`,...params,stamp)
   ]
 }
 return {due,credit,version,locks}
}

export async function history(db:D1Database,{term,person}:Ledger){
 const rows=await all<{reversed:number}>(db,`SELECT r.id,r.amount,r.reference,r.collected_at collectedAt,
  c.name collector,v.id IS NOT NULL reversed,v.reason,v.id reversalId
  FROM receipts r JOIN accounts c ON c.id=r.actor_id LEFT JOIN reversals v ON v.receipt_id=r.id
  WHERE r.term_id=? AND r.person_id=? ORDER BY r.collected_at DESC,r.id`,term,person)
 return rows.map(row=>({...row,reversed:!!row.reversed}))
}

export async function allocations(db:D1Database,id:string){
 return all<Allocation>(db,`SELECT obligation_id obligationId,amount FROM allocations
 WHERE receipt_id=? ORDER BY obligation_id`,id)
}

// Compute the ordered allocation in D1 so even a large receipt requires one insert.
export function allocate(db:D1Database,{term,person}:Ledger,id:string,amount:number){
 return [
   sql(db,`INSERT INTO allocations(receipt_id,obligation_id,amount)
    SELECT ?,id,min(outstanding,?-prior) FROM (
      SELECT b.id,b.outstanding,coalesce(sum(b.outstanding) OVER
       (ORDER BY b.term_id=b.collection_term_id,d.date,b.id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) prior
      FROM balances b JOIN days d ON d.id=b.day_id
      WHERE b.collection_term_id=? AND b.person_id=? AND b.outstanding>0
    ) WHERE prior<?`,id,amount,term,person,amount),
   guard(db,'(SELECT sum(amount) FROM allocations WHERE receipt_id=?)=?',id,amount)
 ]
}

export function bump(db:D1Database,id:string){
 return sql(db,`UPDATE obligations SET version=version+1 WHERE id IN
  (SELECT obligation_id FROM allocations WHERE receipt_id=?)`,id)
}
