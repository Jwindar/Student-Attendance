import {env} from 'cloudflare:test'
import worker from '../../src'
import {digest} from '../services'
import {defaults} from '../../accounts/models'

// Seed a synthetic session directly. Authentication itself is tested in accounts/.
export async function fixture(role='admin',groups:string[]=[],key=crypto.randomUUID() as string){
 const actor={id:key,login:key,name:'Test '+role,role,active:true,version:1,groups,permissions:defaults[role]}
 const db=env.DB
 await db.batch([
   db.prepare('INSERT INTO accounts(id,login,name,role,groups,permissions,active,version,salt,hash) VALUES(?,?,?,?,?,?,1,1,?,?)').bind(key,key,actor.name,role,JSON.stringify(groups),JSON.stringify(actor.permissions),'unused','unused'),
   db.prepare('INSERT INTO sessions(digest,account,expires) VALUES(?,?,?)').bind(await digest(key),key,Date.now()+3600000)
 ])
 const origin='https://test.local'
 async function call(path:string,data?:unknown,method=data===undefined?'GET':'POST',requestKey=crypto.randomUUID() as string){
  const req=new Request(origin+'/api/v1'+path,{method,headers:{Origin:origin,Cookie:'__Host-session='+key,'Idempotency-Key':requestKey,'Content-Type':'application/json'},body:JSON.stringify(data)})
  const res=await worker.fetch(req,{DB:db})
  return {status:res.status,body:await res.json<any>()}
 }
 return {db,actor,call}
}