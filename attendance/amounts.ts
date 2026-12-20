import {all} from '../core/services'

// Origin-term charges stay visible after reopening, payment or carryover.
export async function fines(db:D1Database,term:string,groups:string[]=[]){
 const rows=await all<{person_id:string,total:number}>(db,`SELECT person_id,sum(total) total
   FROM posted WHERE term_id=? AND (?='[]' OR group_id IN (SELECT value FROM json_each(?)))
   GROUP BY person_id`,term,JSON.stringify(groups),JSON.stringify(groups))
 return new Map(rows.map(r=>[r.person_id,r.total]))
}
