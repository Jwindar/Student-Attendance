import type { Env } from '../core/models'
import { digest,error,first,guard,sql } from '../core/services'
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
  const now=Date.now()
  const limits=[['ip:'+req.headers.get('CF-Connecting-IP'),40],['login:'+login,10]] as const
  const keys=await Promise.all(limits.map(([source])=>digest(source)))
  const results=await db.batch([
    sql(db,'DELETE FROM login_attempts WHERE expires<=?',now),
    ...keys.map(k=>sql(db,`INSERT INTO login_attempts VALUES (?,1,?)
      ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts`,k,now+600000))
  ])
  for(let i=0;i<limits.length;i++){
    const row=results[i+1].results[0] as {attempts:number}|undefined
    if(!row || row.attempts>limits[i][1]) error(429,'Too many attempts. Retry in ten minutes.')
  }
}
export function response(actor:Actor|null,token=''){
  return Response.json({user:actor},{headers:{
    'Set-Cookie':'__Host-session='+token+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age='+(token?28800:0)
  }})
}
export async function signIn(req:Request,db:D1Database,actor:Actor) {
  const token=crypto.randomUUID()+crypto.randomUUID()
  await db.batch([
    accessGuard(db,actor),
    sql(db,'DELETE FROM sessions WHERE expires<=?',Date.now()),
    sql(db,'INSERT INTO sessions VALUES (?,?,?)',await digest(token),actor.id,Date.now()+28800000),
    sql(db,'DELETE FROM login_attempts WHERE bucket=?',await digest('login:'+actor.login)),
    sql(db,'UPDATE login_attempts SET attempts=max(0,attempts-1) WHERE bucket=?',await digest('ip:'+req.headers.get('CF-Connecting-IP')))
  ])
  return response(actor,token)
}
