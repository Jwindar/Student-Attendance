import type {Env} from '../core/models'
import {error,first,guard,record,replay,sql} from '../core/services'
import {accessGuard,admin,authorize,user} from '../accounts/services'
import {writable,writeGuard} from '../terms/services'
import {day,label,object} from '../events/services'
import {post,preview,summary} from './services'
import type {Preview} from './models'

export async function billing(req:Request,env:Env,path:string){
 if(req.method!=='POST') error(404,'Unknown route')
 const db=env.DB,actor=await user(req,env)
 admin(actor)
 authorize(actor,'read')
 authorize(actor,'finance')
 if(actor.groups.length) error(403,'Unrestricted administrator required')
 const [, ,id,action,step]=path.split('/')
 const input=object(await req.json())
 const info={actor:actor.id,scope:'billing',key:req.headers.get('Idempotency-Key')??'',payload:{path,input}}
 const prior=await replay(db,info)
 const reopening=action==='reopen'
 const row=step==='confirm'?await first<Preview>(db,`SELECT * FROM billing_previews
   WHERE token=? AND actor=? AND day_id=?`,label(input.token),actor.id,id):null
 if(prior) return row?{...summary(row),...prior}:prior
 const d=await day(db,id)
 await writable(db,d.term_id)
 if(step==='preview') return preview(db,actor,d,info.key,info.payload)
 const reason=reopening?label(input.reason,500):undefined
 if(reopening){
   if(input.version!==d.version||d.state!=='finalized') error(409,'Expected a finalized day at this version')
 }else if(!row||row.version!==d.version||!['open','reopened'].includes(d.state)){
   error(409,'Day changed. Preview again.')
 }
 const version=d.version+1,state=reopening?'reopened':'finalized'
 const changes=[{kind:'day',id,before:d,after:{...d,version,state,reason,amount:row?summary(row).delta:undefined}}]
 const result=await record(db,{...info,id,version,changes},revision=>[
   accessGuard(db,actor),writeGuard(db,d.term_id),
   guard(db,'NOT EXISTS(SELECT 1 FROM billing_previews WHERE actor=? AND request_key=?)',actor.id,info.key),
   guard(db,'EXISTS(SELECT 1 FROM days WHERE id=? AND version=? AND state=?)',id,d.version,d.state),
   ...(row?post(db,d,actor,row,revision):[]),
   sql(db,'UPDATE days SET state=?,version=?,finalized_at=? WHERE id=?',state,version,reopening?null:Date.now(),id)
 ])
 return row?{...summary(row),...result}:result
}
