import {first,guard,error} from '../core/services'
import type {Term} from './models'

export async function term(db:D1Database,id:string){
 return await first<Term>(db,'SELECT * FROM terms WHERE id=?',id)??error(404,'Unknown term')
}

export async function writable(db:D1Database,id:string){
 const row=await term(db,id)
 if(row.state!=='open') error(409,'This term is read-only')
 return row
}

// Repeat the check inside each write batch to cover concurrent locks.
export function writeGuard(db:D1Database,id:string){
 return guard(db,"EXISTS(SELECT 1 FROM terms WHERE id=? AND state='open')",id)
}

export function label(value:unknown){
 if(typeof value!=='string'||!value.trim()||value.length>64) error(422,'Invalid term label')
 return value.trim().replace(/\s+/g,' ')
}
