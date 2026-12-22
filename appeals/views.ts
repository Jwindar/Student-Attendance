import {user} from '../accounts/services'
import type {Env} from '../core/models'
import {error} from '../core/services'
import {getAppeal,listAppeals,reviewAppeal} from './services'

export async function appeals(req:Request,env:Env,path:string){
 const actor=await user(req,env)
 const list=path.match(/^\/terms\/([\w-]+)\/appeals$/)
 if(list&&req.method==='GET') return listAppeals(env.DB,actor,list[1])
 const item=path.match(/^\/appeals\/([\w-]+)(?:\/(review))?$/)
 if(item&&!item[2]&&req.method==='GET') return getAppeal(env.DB,actor,item[1])
 if(item&&item[2]==='review'&&req.method==='POST') return reviewAppeal(req,env.DB,actor,item[1])
 error(404,'Unknown route')
}
