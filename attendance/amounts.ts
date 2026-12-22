import {sql} from '../core/services'

export function finesStatement(db:D1Database,term:string,groups:string[]=[]){
 const g=JSON.stringify(groups)
 return sql(db,`SELECT p.person_id,sum(p.total) total
   FROM posted p JOIN days d ON d.id=p.day_id
   WHERE p.term_id=? AND d.state='finalized' AND (?='[]' OR p.group_id IN (SELECT value FROM json_each(?)))
   GROUP BY p.person_id`,term,g,g)
}
export function toFinesMap(rows:{person_id:string,total:number}[]){
 return new Map(rows.map(r=>[r.person_id,r.total]))
}
// Count only finalized origin-term events; reopened events stay excluded until finalized again.
export async function fines(db:D1Database,term:string,groups:string[]=[]){
 const res=await finesStatement(db,term,groups).all<{person_id:string,total:number}>()
 return toFinesMap(res.results)
}
