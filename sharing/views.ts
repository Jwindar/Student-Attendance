import {accessGuard,admin,authorize,user} from '../accounts/services'
import type {Env} from '../core/models'
import {all,digest,error,first,guard,record,replay,sql} from '../core/services'
import {term,writable,writeGuard} from '../terms/services'
import type {Share} from './models'
import {projection,publicView} from './services'
import {submitAppeal} from '../appeals/services'

export async function sharing(req:Request,env:Env,path:string){
 const db=env.DB
 if(path==='/lookup')return publicView(req,db,undefined,req.method==='POST')
 if(path==='/lookup/appeals')return submitAppeal(req,db)
 const link=path.match(/^\/s\/([\w-]+)(?:\/(lookup|appeals))?$/)
 if(link){
  if(link[2]==='appeals')return submitAppeal(req,db,link[1])
  return publicView(req,db,link[1],link[2]==='lookup')
 }
 const actor=await user(req,env)
 admin(actor)
 const target=path.match(/^\/terms\/([\w-]+)\/shares(\/preview)?$/)
 const edit=path.match(/^(?:\/terms\/([\w-]+))?\/shares\/([\w-]+)\/(rotate|revoke)$/)
 const old=edit?await first<Share>(db,'SELECT * FROM shares WHERE id=?',edit[2]):null
 if(!target&&(!old||edit?.[1]&&old.term_id!==edit[1]))error(404,'Unknown link')
 const t=target?.[1]??old!.term_id
 const revoke=edit?.[3]==='revoke'
 if(!revoke){
  if(actor.groups.length)error(403,'Full roster access required')
  authorize(actor,'read')
  authorize(actor,'finance')
 }
 if(req.method==='GET'&&target){
  if(target[2]){
   const query=new URL(req.url).searchParams
   const mode=query.get('mode'),payments=query.get('payments')
   if((mode!=='sheet'&&mode!=='lookup')||(payments!=='0'&&payments!=='1'))error(422,'Invalid preview')
   return projection(db,t,mode,payments==='1',null)
  }
  await term(db,t)
  const rows=await all<Share>(db,'SELECT id,mode,payments,active,token FROM shares WHERE term_id=? AND active=1',t)
  return {shares:rows.map(({token,...row})=>({...row,active:true,payments:!!row.payments,url:token?'/s/'+token:null}))}
 }
 if(req.method!=='POST'||target?.[2])error(404,'Unknown route')
 const data=await req.json<Record<string,unknown>>()
 if(!data||typeof data!=='object'||Array.isArray(data))error(422,'Invalid settings')
 const request={actor:actor.id,scope:'sharing:'+t,key:req.headers.get('Idempotency-Key')??'',payload:{path,data}}
 const prior=await replay(db,request)
 if(prior)return prior
 const batch:D1PreparedStatement[]=[accessGuard(db,actor)]
 if(!revoke){
  await writable(db,t)
  batch.push(writeGuard(db,t))
 }
 const secret=crypto.randomUUID().replaceAll('-','')
 const hash=await digest(secret)
 let id:string=crypto.randomUUID(),version=1
 const mode=old?.mode??(data.mode===undefined?'lookup':data.mode)
 const payments=old?!!old.payments:data.payments===undefined?false:data.payments
 if((mode!=='lookup'&&mode!=='sheet')||typeof payments!=='boolean')error(422,'Invalid settings')
 if(old){
  batch.push(guard(db,'EXISTS(SELECT 1 FROM shares WHERE id=? AND active=1 AND version=?)',old.id,old.version),
   sql(db,'UPDATE shares SET active=0,token=NULL,version=version+1 WHERE id=?',old.id))
  if(revoke){id=old.id;version=old.version+1}
 }
 if(!revoke)batch.push(sql(db,'INSERT INTO shares(id,term_id,mode,payments,digest,token) VALUES (?,?,?,?,?,?)',id,t,mode,+payments,hash,secret))
 const changes=[{kind:'share',id,before:old?{id:old.id,active:true}:null,
  after:{termId:t,version,active:!revoke,mode}}]
 let created=''
 const receipt=await record(db,{...request,id,version,changes},revision=>{created=revision;return batch})
 // Only the winning request can reveal a fresh secret.
 return revoke||created!==receipt.revisionId?receipt:{...receipt,url:'/s/'+secret}
}
