import type {Env} from '../core/models'
import {digest,error,first} from '../core/services'
import {authorize,user} from '../accounts/services'
import {groups} from '../events/models'
import {summary} from './services'
import {attendanceExport,summaryExport} from './exports'

export async function reports(req:Request,env:Env,path:string){
 if(req.method!=='GET') error(404,'Unknown route')
 const [,,id,resource]=path.split('/')
 const head=async()=>first<{revision_id:string}>(env.DB,'SELECT revision_id FROM revisions ORDER BY rowid DESC LIMIT 1')
 const before=resource==='export'?await head():null
 const actor=await user(req,env)
 const params=new URL(req.url).searchParams
 const group=params.get('group')??undefined
 if(group!==undefined&&!groups.includes(group)) error(422,'Invalid group')
 if(resource==='summary'){
   authorize(actor,'finance',group)
   return summary(env.DB,id,actor.groups,group)
 }
 authorize(actor,'export',group)
 const format=params.get('format'),report=params.get('report')
 if(format!=='xlsx'&&format!=='pdf') error(422,'Invalid format')
 const offset=Number(params.get('offset')??0),limit=Number(params.get('limit')??200)
 if(!Number.isSafeInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>500)
   error(422,'Invalid page')
 if(report==='summary') authorize(actor,'finance',group)
 else if(report==='attendance'&&group) authorize(actor,'read',group)
 else error(422,'Specify summary or attendance with a group')
 const revision=await digest({head:before?.revision_id??'',actor:actor.id,version:actor.version,
   term:id,group:group??'',report,format,limit})
 const expected=params.get('revision')
 const stale=()=>error(409,'The report changed. Restart the export.')
 if((offset>0||expected!==null)&&expected!==revision) stale()
 const result=report==='summary'
   ? await summaryExport(env.DB,id,actor.groups,group,{offset,limit})
   : await attendanceExport(env.DB,id,actor.groups,group!,{offset,limit})
 if((await head())?.revision_id!==before?.revision_id) stale()
 return {...result,revision}
}
