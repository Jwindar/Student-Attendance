import {all,digest,error,first,guard,sql} from '../core/services'
import {accessGuard,type Actor} from '../accounts/services'
import {writeGuard} from '../terms/services'
import type {Day} from '../events/models'
import type {GroupSummary,Preview} from './models'

export async function assess(db:D1Database,id:string,person:string){
 const rows=await all<{component:string,amount:number}>(db,`SELECT component,amount
   FROM assessment_targets WHERE day_id=? AND person_id=? AND amount>0`,id,person)
 return Object.fromEntries(rows.map(r=>[r.component,r.amount]))
}

// Cells are never removed and each edit increments its version, including undo.
// The day version separately protects rates, eligibility and previous postings.
const stamp='(SELECT coalesce(sum(version),0) FROM cells WHERE day_id=?)'
export function snapshot(db:D1Database,d:Day,checks:number){
 return guard(db,`EXISTS(SELECT 1 FROM days WHERE id=? AND version=? AND state=?) AND ${stamp}=?`,
   d.id,d.version,d.state,d.id,checks)
}
export function summary(row:Preview){
 return {token:row.token,version:row.version,...JSON.parse(row.summary)}
}
export async function preview(db:D1Database,actor:Actor,d:Day,key:string,payload:unknown){
 const hash=await digest(payload)
 const read=()=>first<Preview>(db,`SELECT * FROM billing_previews WHERE actor=? AND request_key=?`,actor.id,key)
 function result(row:Preview){
   if(row.digest!==hash) error(409,'Request key already used')
   return summary(row)
 }
 const prior=await read()
 if(prior) return result(prior)
 if(!['open','reopened'].includes(d.state)) error(409,'Open or reopen the day first')
 const checks=(await first<{n:number}>(db,'SELECT '+stamp+' n',d.id))!.n
 const totals=await all<GroupSummary>(db,`SELECT group_id AS "group",
   count(DISTINCT CASE WHEN missing OR delta<>0 THEN person_id END) affected,
   sum(missing) missing,sum(delta) delta,sum(amount) amount
   FROM assessment_deltas WHERE day_id=? GROUP BY group_id`,d.id)
 const groups=d.groups.map(group=>totals.find(t=>t.group===group)??{group,affected:0,missing:0,delta:0,amount:0})
 const delta=groups.reduce((n,g)=>n+g.delta,0)
 if(!Number.isSafeInteger(delta)||groups.some(g=>!Number.isSafeInteger(g.delta)||!Number.isSafeInteger(g.amount)))
   error(422,'Total too large')
 try{
   await db.batch([accessGuard(db,actor),writeGuard(db,d.term_id),snapshot(db,d,checks),
     guard(db,"NOT EXISTS(SELECT 1 FROM revisions WHERE actor=? AND scope='billing' AND request_key=?)",actor.id,key),
     sql(db,`INSERT INTO billing_previews VALUES(?,?,?,?,?,?,?,?,?)
       ON CONFLICT(actor,request_key) DO NOTHING`,crypto.randomUUID(),actor.id,d.id,key,hash,
       d.version,checks,JSON.stringify({groups,delta}),Date.now()+300000)])
 }catch(e){
   if(String(e).includes('stale_state')) error(409,'Attendance changed. Preview again.')
   throw e
 }
 return result((await read())!)
}

const uuid="lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-8'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))"
// No client-provided amounts or large bound arrays. Read and post within
// the same D1 transaction after checking the preview snapshot.
export function post(db:D1Database,d:Day,actor:Actor,row:Preview,revision:string){
 return [
   snapshot(db,d,row.checks),
   guard(db,`EXISTS(SELECT 1 FROM billing_previews WHERE token=? AND actor=? AND day_id=?
     AND version=? AND checks=? AND expires>CAST((julianday('now')-2440587.5)*86400000 AS INTEGER))`,
     row.token,actor.id,d.id,d.version,row.checks),
   guard(db,`NOT EXISTS(SELECT 1 FROM assessment_deltas a
     JOIN obligations o ON o.id=a.obligation_id JOIN terms t ON t.id=o.collection_term_id
     WHERE a.day_id=? AND a.delta<>0 AND t.state<>'open')`,d.id),
   sql(db,`INSERT INTO adjustments(id,obligation_id,amount,revision_id)
     SELECT ${uuid},obligation_id,delta,? FROM assessment_deltas
     WHERE day_id=? AND obligation_id IS NOT NULL AND delta<>0`,revision,d.id),
   sql(db,`UPDATE obligations SET version=version+1 WHERE day_id=? AND EXISTS
     (SELECT 1 FROM adjustments WHERE obligation_id=obligations.id AND revision_id=?)`,d.id,revision),
   sql(db,`INSERT INTO obligations(id,term_id,day_id,person_id,component,group_id,collection_term_id,amount,revision_id)
     SELECT ${uuid},?,day_id,person_id,component,group_id,?,amount,? FROM assessment_deltas
     WHERE day_id=? AND obligation_id IS NULL AND amount>0`,d.term_id,d.term_id,revision,d.id)
 ]
}
