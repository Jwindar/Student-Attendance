import {all} from '../core/services'
import type {Person} from './models'

export function clean(s:string){return s.normalize('NFC').trim().replace(/\s+/gu,' ')}
function key(s:string){return clean(s).toLowerCase()}
export function name_keys({surname,given,middle}:Pick<Person,'surname'|'given'|'middle'>){
 return new Set([key(given+' '+middle+' '+surname),key(surname+', '+given+' '+middle)])
}
// Internal only. Count every group before applying any staff visibility restrictions.
export async function candidate_count(db:D1Database,term:string,name:string){
 const rows=await all<{name:string}>(db,'SELECT name FROM memberships WHERE term_id=?',term)
 const search=key(name)
 return rows.filter(row=>{
   const i=row.name.lastIndexOf(', ')
   return key(row.name)===search || (i>=0 && key(row.name.slice(i+2)+' '+row.name.slice(0,i))===search)
 }).length
}
