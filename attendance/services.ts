import {accessGuard,authorize,type Actor} from '../accounts/services'
import type {Change} from '../core/models'
import {all,error,guard,record,replay,sql} from '../core/services'
import {day} from '../events/services'
import {writeGuard} from '../terms/services'
import type {Check,DayCheck,Source} from './models'

type Current={
 idx:number,eligibility:string,term:string,state:string,dayVersion:number,termState:string,
 frozen:string,current:string,active:number,version:number,value:string,reason:string
}
const targets=`
 FROM json_each(?) j
 JOIN days d ON d.id=j.value->>'$.day'
 JOIN terms t ON t.id=d.term_id
 JOIN checkpoints k ON k.day_id=d.id AND k.id=j.value->>'$.checkpoint'
 JOIN eligibility e ON e.day_id=d.id AND e.person_id=j.value->>'$.person'
 JOIN memberships m ON m.term_id=d.term_id AND m.person_id=e.person_id
 LEFT JOIN cells c ON c.eligibility_id=e.id AND c.checkpoint_id=k.id`

async function inspect(db:D1Database,actor:Actor,checks:DayCheck[],source:Source){
 authorize(actor,'check')
 if(source==='import') authorize(actor,'import')
 const unique=new Set<string>()
 for(const x of checks){
   if(!x||![x.day,x.person,x.checkpoint].every(s=>typeof s==='string'&&/^[\w-]{1,128}$/.test(s))
     ||!Number.isSafeInteger(x.version)||x.version<0||!['checked','unchecked','excused'].includes(x.value))
     error(422,'Invalid check')
   if(x.value==='excused'&&(typeof x.reason!=='string'||!x.reason.trim()||x.reason.length>500))
     error(422,'Enter an excuse reason of up to 500 characters')
   const key=x.person+':'+x.checkpoint
   if(unique.has(key)) error(422,'Duplicate check')
   unique.add(key)
 }
 const rows=await all<Current>(db,`SELECT j.key idx,e.id eligibility,d.term_id term,d.state,d.version dayVersion,
   t.state termState,e.group_id frozen,m.group_id current,e.active,coalesce(c.version,0) version,
   coalesce(c.value,'unchecked') value,coalesce(c.reason,'') reason `+targets,JSON.stringify(checks))
 if(rows.length!==checks.length) error(403,'Check unavailable')
 for(const r of rows){
   authorize(actor,'check',r.frozen)
   authorize(actor,'check',r.current)
   if(r.term!==rows[0].term) error(422,'Cannot combine terms')
 }
 return rows
}

function prepare(db:D1Database,actor:Actor,checks:DayCheck[],source:Source,rows:Current[]){
 const changes:Change[]=[]
 const data=rows.map(r=>{
   const x=checks[r.idx]
   if(!r.active) error(403,'Ineligible student')
   if(r.termState!=='open'||!['open','reopened'].includes(r.state)) error(409,'Attendance is read-only')
   if(x.version!==r.version) error(409,'Another editor changed this check. Refresh and review.')
   if(source==='import'&&(r.value!=='unchecked'||x.value!=='checked')) error(409,'Import can only check pending attendance')
   const reason=x.value==='excused'?x.reason!.trim():''
   const refs={termId:r.term,dayId:x.day,personId:x.person,checkpointId:x.checkpoint,groupId:r.frozen,source}
   changes.push({kind:'cell',id:x.person+':'+x.checkpoint,
     before:{...refs,value:r.value,reason:r.reason,version:r.version},
     after:{...refs,value:x.value,reason,version:r.version+1}})
   return {...x,reason,eligibility:r.eligibility,current:r.current,frozen:r.frozen,dayVersion:r.dayVersion}
 })
 const payload=JSON.stringify(data)
 function build(revisionId:string):D1PreparedStatement[]{
   if(!data.length) return []
   return [accessGuard(db,actor),writeGuard(db,rows[0].term),
     guard(db,`(SELECT count(*) `+targets+`
       WHERE d.term_id=? AND d.state IN ('open','reopened') AND d.version=j.value->>'$.dayVersion'
       AND e.id=j.value->>'$.eligibility' AND e.active=1 AND e.group_id=j.value->>'$.frozen'
       AND m.group_id=j.value->>'$.current' AND coalesce(c.version,0)=j.value->>'$.version')=?`,
       payload,rows[0].term,data.length),
     sql(db,`INSERT INTO cells(day_id,eligibility_id,checkpoint_id,value,reason,version,revision_id)
       SELECT j.value->>'$.day',j.value->>'$.eligibility',j.value->>'$.checkpoint',j.value->>'$.value',
         j.value->>'$.reason',(j.value->>'$.version')+1,? FROM json_each(?) j WHERE true
       ON CONFLICT(eligibility_id,checkpoint_id) DO UPDATE SET value=excluded.value,
         reason=excluded.reason,version=excluded.version,revision_id=excluded.revision_id`,revisionId,payload)]
 }
 return {changes,build}
}

// Import and history append their own preview guards and call record once per action.
export async function prepareChecks(db:D1Database,actor:Actor,checks:DayCheck[],source:Source){
 return prepare(db,actor,checks,source,await inspect(db,actor,checks,source))
}

export async function save_checks(db:D1Database,actor:Actor,id:string,input:Check[],key:string){
 authorize(actor,'check')
 if(!Array.isArray(input)||!input.length||input.length>1000) error(422,'Select 1 to 1000 checks')
 const event=await day(db,id)
 const checks=input.map(x=>({person:x?.person,checkpoint:x?.checkpoint,value:x?.value,
   reason:x?.reason,version:x?.version,day:id}))
 const rows=await inspect(db,actor,checks,'manual')
 const request={actor:actor.id,scope:'sheet:'+event.term_id,key,payload:{id,input}}
 const versions=checks.map(({person,checkpoint,version})=>({person,checkpoint,version:version+1}))
 const previous=await replay(db,request)
 if(previous) return {...previous,versions}
 const {changes,build}=prepare(db,actor,checks,'manual',rows)
 const saved=await record(db,{...request,id,version:Math.max(...versions.map(v=>v.version)),changes},build)
 return {...saved,versions}
}
