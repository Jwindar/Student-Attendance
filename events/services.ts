import {all,error,first,sql} from '../core/services'
import {clocks,groups,kinds,type Day,type Input,type Settings,type Windows} from './models'

export function object(v:unknown):Input {
 if(!v||typeof v!=='object'||Array.isArray(v)) error(422,'Expected an object')
 return v as Input
}
export function label(v:unknown,max=120){
 if(typeof v!=='string'||!v.trim()||v.length>max) error(422,'Invalid or missing text')
 return v.trim()
}
function selection(v:unknown,options:string[]){
 if(!Array.isArray(v)||!v.length||v.some(k=>!options.includes(k))||new Set(v).size!==v.length)
   error(422,'Invalid groups or sessions')
 return options.filter(k=>v.includes(k))
}
function zone(v:unknown){
 const value=label(v,80)
 try{ new Intl.DateTimeFormat('en',{timeZone:value}) }
 catch{ error(422,'Invalid time zone') }
 return value
}
function windows(v:unknown){
 const input=object(v)
 const result:Windows={}
 const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/
 for(const [kind,pair] of Object.entries(input)){
   if(!clocks.includes(kind)||!Array.isArray(pair)||pair.length!==2||
      pair.some((t,i)=>typeof t!=='string'||(!time.test(t)&&!(i===1&&t==='24:00')))||pair[0]>=pair[1])
     error(422,'Invalid cutoff window')
   if(Object.values(result).some(([start,end])=>start<pair[1]&&pair[0]<end))
     error(422,'Overlapping cutoff windows')
   result[kind]=[pair[0],pair[1]]
 }
 return result
}
function rates(v:unknown,base:Settings['rates']){
 const input=object(v)
 function category(key:'student'|'officer'){
   const result={...base[key]}
   for(const [kind,amount] of Object.entries(object(input[key]===undefined?{}:input[key]))){
     if(!kinds.includes(kind)||typeof amount!=='number'||!Number.isSafeInteger(amount)||amount<0)
       error(422,'Rates must be nonnegative whole centavos')
     result[kind]=amount
   }
   return result
 }
 return {student:category('student'),officer:category('officer')}
}
export async function settings(db:D1Database):Promise<Settings>{
 const row=await first<{department:string,zone:string,windows:string,rates:string,version:number}>(db,
   'SELECT department,zone,windows,rates,version FROM settings WHERE id=1')
 if(row) return {...row,windows:JSON.parse(row.windows),rates:JSON.parse(row.rates)}
 const tariff=(unit:number)=>Object.fromEntries(kinds.map(k=>[k,k==='UNIFORM'?10000:unit]))
 return {department:'Computer Engineering',zone:'Asia/Manila',windows:{},version:0,
   rates:{student:tariff(2500),officer:tariff(5000)}}
}
export function configure(input:Input,before:Settings):Settings{
 const next={...before,...input}
 return {department:label(next.department),zone:zone(next.zone),windows:windows(next.windows),
   rates:rates(next.rates,before.rates),version:before.version+1}
}
function maximum(day:Pick<Day,'mode'|'rates'|'checkpoints'|'uniform'>){
 const keys=day.mode==='flat'?['FLAT',...(day.uniform?['UNIFORM']:[])]:day.checkpoints.map(c=>c.kind)
 function total(rate:Record<string,number>){
   const sum=keys.reduce((n,k)=>n+rate[k],0)
   if(!Number.isSafeInteger(sum)) error(422,'Daily total too large')
   return sum
 }
 return {student:total(day.rates.student),officer:total(day.rates.officer)}
}
export function configureDay(input:Input,term_id:string,defaults:Settings,before?:Day):Day{
 const data:Input={groups,uniform:false,mode:'check',...before,...input}
 const {title,date,uniform,mode}=data
 const sessions=selection(data.sessions,['AM','PM'])
 const selected=selection(data.groups,groups)
 if(typeof date!=='string'||!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||
     new Date(date).toISOString().slice(0,10)!==date) error(422,'Invalid date')
 if(typeof uniform!=='boolean'||(mode!=='check'&&mode!=='flat')) error(422,'Invalid daily settings')
 const enabled=clocks.filter(k=>sessions.includes(k.slice(0,2)))
 if(uniform) enabled.push('UNIFORM')
 const checkpoints=enabled.map(kind=>before?.checkpoints.find(c=>c.kind===kind)??{id:crypto.randomUUID(),kind})
 const original=before??defaults
 const tariff=rates(input.rates===undefined?{}:input.rates,original.rates)
 const next:Omit<Day,'maximum'>={
   id:before?.id??crypto.randomUUID(),term_id,title:label(title),date,uniform,groups:selected,sessions,
   windows:windows(input.windows===undefined?original.windows:input.windows),
   zone:zone(input.zone===undefined?original.zone:input.zone),mode,rates:tariff,
   state:before?.state??'open',version:(before?.version??0)+1,checkpoints
 }
 if(before&&(before.date!==date||before.uniform!==uniform||
    String(before.sessions)!==String(sessions)||String(before.groups)!==String(selected)||
    before.zone!==next.zone||clocks.some(k=>String(before.windows[k])!==String(next.windows[k]))))
   error(409,'Opened days retain their original schedule, groups and checks')
 return {...next,maximum:maximum(next)}
}

export type StoredDay=Omit<Day,'groups'|'sessions'|'uniform'|'rates'|'windows'|'checkpoints'|'maximum'> &
 {groups:string,sessions:string,uniform:number,rates:string,windows:string,checks:string}
export function daysStatement(db:D1Database,term:string){
 return sql(db,`SELECT d.*,(SELECT json_group_array(json_object('id',c.id,'kind',c.kind))
   FROM checkpoints c WHERE c.day_id=d.id) AS checks FROM days d WHERE d.term_id=? ORDER BY date,title`,term)
}
export function parseDays(rows:StoredDay[]):Day[]{
 return rows.map(({checks,...row})=>{
   const checkpoints:Day['checkpoints']=JSON.parse(checks)
   checkpoints.sort((a,b)=>kinds.indexOf(a.kind)-kinds.indexOf(b.kind))
   const parsed={...row,groups:JSON.parse(row.groups),sessions:JSON.parse(row.sessions),uniform:!!row.uniform,
     rates:JSON.parse(row.rates),windows:JSON.parse(row.windows),checkpoints}
   return {...parsed,maximum:maximum(parsed)}
 })
}
async function load(db:D1Database,where:string,value:string):Promise<Day[]>{
 const rows=await all<StoredDay>(db,`SELECT d.*,(SELECT json_group_array(json_object('id',c.id,'kind',c.kind))
   FROM checkpoints c WHERE c.day_id=d.id) AS checks FROM days d WHERE ${where} ORDER BY date,title`,value)
 return parseDays(rows)
}
export const days=(db:D1Database,term:string)=>load(db,'d.term_id=?',term)
export async function day(db:D1Database,id:string){
 return (await load(db,'d.id=?',id))[0]??error(404,'Unknown day')
}
