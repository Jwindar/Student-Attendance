import type { Env } from '../core/models'
import { digest,error,first,guard,rateLimit,sql } from '../core/services'
import type { Term } from '../terms/models'
import type { Actor,Row } from './models'

export type { Actor } from './models'
export function profile(row:Row):Actor {
  const {id,login,name,role,version}=row
  return {id,login,name,role,version,active:!!row.active,
    groups:JSON.parse(row.groups),permissions:JSON.parse(row.permissions)}
}
export function authorize(actor:Actor,permission:string,group?:string) {
  if(!actor.active || !actor.permissions.includes(permission) ||
    (group!==undefined && actor.groups.length && !actor.groups.includes(group)))
    error(403,'Permission denied')
  return true
}
export function admin(actor:Actor) {
  if(!actor.active || actor.role!=='admin') error(403,'Administrator required')
  return true
}
export function accessGuard(db:D1Database,actor:Actor) {
  return guard(db,'EXISTS(SELECT 1 FROM accounts WHERE id=? AND active=1 AND version=?)',actor.id,actor.version)
}
export function sessionKey(req:Request) {
  const token=req.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-session=([^;]+)/)?.[1]
  return token?digest(token):null
}
export async function current(req:Request,{DB}:Env) {
  const key=await sessionKey(req)
  if(!key) return null
  const row=await first<Row>(DB,`SELECT a.* FROM accounts a JOIN sessions s ON a.id=s.account
    WHERE s.digest=? AND s.expires>? AND a.active=1`,key,Date.now())
  return row?profile(row):null
}
export async function user(req:Request,env:Env) {
  return await current(req,env)??error(401,'Sign in required')
}

const bytes=new TextEncoder()
export async function derive(password:string,salt:string,iterations:100000|600000=100000){
  const key=await crypto.subtle.importKey('raw',bytes.encode(password),'PBKDF2',false,['deriveBits'])
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:bytes.encode(salt),
    iterations,hash:'SHA-256'},key,256)
  return btoa(String.fromCharCode(...new Uint8Array(bits)))
}
export function equal(a:string,b:string){
  const x=bytes.encode(a),y=bytes.encode(b)
  if(x.length!==y.length) return false
  let diff=0
  for(let i=0;i<x.length;i++) diff|=x[i]^y[i]
  return diff===0
}
export async function throttle(req:Request,db:D1Database,login:string){
  await rateLimit(db,'login_attempts',
    [['ip:'+req.headers.get('CF-Connecting-IP'),40,600000],['login:'+login,10,600000]],
    Date.now(),'Too many attempts. Retry in ten minutes.')
}
export function bootData(actor:Actor,termsRows:Term[],deptRow?:{department:string}){
  return {
    ...(actor.role==='admin'||actor.permissions.includes('read')?{terms:termsRows.map(r=>({...r,active:!!r.active}))}:{}),
    ...(actor.role==='admin'?{department:deptRow?.department||'Computer Engineering'}:{})
  }
}
export function response(actor:Actor|null,token='',extra:Record<string,unknown>={}){
  return Response.json({user:actor,...extra},{headers:{
    'Set-Cookie':'__Host-session='+token+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age='+(token?28800:0)
  }})
}
export async function signIn(req:Request,db:D1Database,actor:Actor,boot=false) {
  const token=crypto.randomUUID()+crypto.randomUUID()
  const stmts=[
    accessGuard(db,actor),
    sql(db,'DELETE FROM sessions WHERE expires<=?',Date.now()),
    sql(db,'INSERT INTO sessions VALUES (?,?,?)',await digest(token),actor.id,Date.now()+28800000),
    sql(db,'DELETE FROM login_attempts WHERE bucket=?',await digest('login:'+actor.login)),
    sql(db,'UPDATE login_attempts SET attempts=max(0,attempts-1) WHERE bucket=?',await digest('ip:'+req.headers.get('CF-Connecting-IP'))),
    ...(boot?[
      sql(db,'SELECT * FROM terms ORDER BY active DESC,year DESC,semester DESC'),
      sql(db,'SELECT department FROM settings WHERE id=1')
    ]:[])
  ]
  const res=await db.batch(stmts)
  const extra=boot?bootData(actor,res[5].results as Term[],res[6].results[0] as {department:string}|undefined):{}
  return response(actor,token,extra)
}
