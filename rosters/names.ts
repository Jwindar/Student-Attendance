import {all} from '../core/services'
import type {Person} from './models'

export function clean(s:string){return s.normalize('NFC').trim().replace(/\s+/gu,' ')}
function key(s:string){return clean(s).toLowerCase()}
export function name_keys({surname,given,middle}:Pick<Person,'surname'|'given'|'middle'>){
 return new Set([key(given+' '+middle+' '+surname),key(surname+', '+given+' '+middle)])
}
// Internal only. Count every group before applying any staff visibility restrictions.
export async function candidate_count(db:D1Database,term:string,name:string){
 const rows=await all<Pick<Person,'surname'|'given'|'middle'>>(db,`SELECT p.surname,p.given,p.middle
   FROM memberships m JOIN people p ON p.id=m.person_id WHERE m.term_id=?`,term)
 const search=key(name)
 return rows.filter(row=>name_keys(row).has(search)).length
}
