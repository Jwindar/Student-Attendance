import {admin,authorize,csrf,user} from '../accounts/services'
import type {Env} from '../core/models'
import {error} from '../core/services'
import {label,object} from '../events/services'
import {timeline,apply,preview} from './services'

export async function history(req:Request,env:Env,path:string){
 csrf(req)
 const actor=await user(req,env)
 const [,resource,id,action,group,,cell]=path.split('/')
 const undo=action==='undo'
 if(!undo){
   admin(actor)
   authorize(actor,'read')
   if(actor.groups.length) error(403,'Unrestricted administrator required')
 }
 if(resource==='terms'&&req.method==='GET')
   return timeline(env.DB,id,group,new URL(req.url).searchParams,!!cell)
 if(resource!=='history'||req.method!=='POST') error(404,'Unknown route')
 authorize(actor,'check')
 const key=label(req.headers.get('Idempotency-Key'),128)
 const input=object(await req.json())
 if(group==='preview') return preview(env.DB,actor,id,label(input.term),label(input.group),key)
 return apply(env.DB,actor,id,key,input,undo)
}
