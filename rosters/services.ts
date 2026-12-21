import {all,error,sql} from '../core/services'
import type {Enrollment,Person} from './models'
import {clean} from './names'

export function promoted(member:{year:number,officer:number},options:{promote:boolean,retainOfficers:boolean,graduate?:boolean}){
 if(options.promote && member.year===4 && options.graduate) return null
 return {year:Math.min(4,member.year+Number(options.promote)),officer:options.retainOfficers?member.officer:0}
}

export function assignment(group:unknown,value:unknown){
 if(typeof group!=='string' || !/^(1|2|3|4|officers)$/.test(group)) error(422,'Unknown group')
 if((typeof value!=='string'&&typeof value!=='number')|| !/^[1-4]$/.test(String(value)) ||
   (group!=='officers'&&String(value)!==group)) error(422,'Invalid year for group')
 return {group,year:Number(value),officer:Number(group==='officers')}
}

export function display(surname:string,given:string,middle:string){
 return clean(surname+', '+given+' '+middle)
}

export async function preview(db:D1Database,actor:string,term:string,group:string,year:number,text:unknown){
 if(typeof text!=='string'||!text.trim()||text.length>300000) error(422,'Provide up to 300,000 characters')
 const errors:{line:number,error:string}[]=[]
 const rows:Enrollment[]=[]
 const seen=new Set<string>()
 const input=text.split(/\r\n?|\n/).map((s,i)=>({line:i+1,fields:s.split('\t').map(clean)}))
 if(input.length>3001) error(422,'Paste up to 3,000 rows')
 const matches=await all<Person & {enrolled:number}>(db,`SELECT p.*,m.person_id IS NOT NULL AS enrolled
   FROM people p LEFT JOIN memberships m ON m.person_id=p.id AND m.term_id=?
   WHERE p.number IN (SELECT value FROM json_each(?))`,term,JSON.stringify(input.map(r=>r.fields[0])))
 const people=new Map(matches.map(p=>[p.number,p]))
 for(const {line,fields} of input){
   if(fields.length===1 && !fields[0]) continue
   const [number,surname,given,middle='']=fields
   const existing=people.get(number)
   const name=display(surname,given,middle)
   if(!number||!surname||!given) errors.push({line,error:'ID, surname and given names are required'})
   else if(fields.length>4 || fields.some(s=>s.length>128)) errors.push({line,error:'Invalid column count or length'})
   else if(seen.has(number)||existing?.enrolled) errors.push({line,error:'Duplicate ID'})
   else if(existing && (existing.surname!==surname||existing.given!==given||existing.middle!==middle))
     errors.push({line,error:'ID already in use. Verify with an administrator.'})
   else rows.push({id:existing?.id??crypto.randomUUID(),number,surname,given,middle,name,known:!!existing})
   seen.add(number)
 }
 if(errors.length) return {count:rows.length,errors,token:null}
 const token=crypto.randomUUID()
 await db.batch([
   // Confirmed rows retain only authorization metadata for receipt replay.
   sql(db,'DELETE FROM roster_previews WHERE used=0 AND expires<=?',Date.now()),
   sql(db,'INSERT INTO roster_previews(token,actor,term_id,group_id,year,data,expires) VALUES(?,?,?,?,?,?,?)',
     token,actor,term,group,year,JSON.stringify(rows),Date.now()+600000)
 ])
 return {count:rows.length,errors,token}
}
