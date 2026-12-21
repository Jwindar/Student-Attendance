import type {Env} from '../core/models'
import {error} from '../core/services'
import {authorize,user} from '../accounts/services'
import {day,object} from '../events/services'
import {batches,confirm,preview,undo} from './services'

export async function imports(req:Request,env:Env,path:string){
 const actor=await user(req,env)
 authorize(actor,'check')
 authorize(actor,'import')
 const [,resource,id,,action]=path.split('/')
 const db=env.DB
 if(req.method==='GET'&&resource==='days'&&!action) return batches(db,actor,await day(db,id))
 if(req.method==='POST'){
   const input=object(await req.json()),key=req.headers.get('Idempotency-Key')??''
   if(resource==='imports') return undo(db,actor,id,input.reason,key)
   const event=await day(db,id)
   if(action==='preview') return preview(db,actor,event,input.rows,key)
   if(action==='confirm') return confirm(db,actor,event,input.token,key)
 }
 error(404,'Unknown route')
}
