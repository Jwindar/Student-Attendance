import {all} from '../core/services'

// Count only finalized origin-term events; reopened events stay excluded until finalized again.
export async function fines(db:D1Database,term:string,groups:string[]=[]){
 const rows=await all<{person_id:string,total:number}>(db,`SELECT p.person_id,sum(p.total) total
   FROM posted p JOIN days d ON d.id=p.day_id
   WHERE p.term_id=? AND d.state='finalized' AND (?='[]' OR p.group_id IN (SELECT value FROM json_each(?)))
   GROUP BY p.person_id`,term,JSON.stringify(groups),JSON.stringify(groups))
 return new Map(rows.map(r=>[r.person_id,r.total]))
}
