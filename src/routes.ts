import type { Env } from '../core/models'
import { error } from '../core/services'

export async function route(req:Request,env:Env,path:string):Promise<unknown> {
  if(req.method==='GET' && path==='/health') return {ok:true}
  error(404,'Unknown route')
}
