import { env } from 'cloudflare:test'
import { beforeEach,expect,test } from 'vitest'
import worker from '../../src'

beforeEach(async()=>{
  await env.DB.batch(['sessions','accounts','login_attempts'].map(table=>env.DB.prepare('DELETE FROM '+table)))
})

const origin='https://app.example'
const secret='synthetic test setup key'
const password='synthetic password'
const admin={name:'Admin',login:'001',password,secret}
const bindings={DB:env.DB,BOOTSTRAP_SECRET:secret}
function request(path:string,data?:unknown,cookie='',method=data?'POST':'GET',key:string=crypto.randomUUID()){
  return new Request(origin+'/api/v1/'+path,{method,headers:{origin,cookie,'Idempotency-Key':key,
    'Content-Type':'application/json'},body:JSON.stringify(data)})
}
async function call(...args:Parameters<typeof request>){
  const res=await worker.fetch(request(...args),bindings)
  const cookie=res.headers.get('Set-Cookie')?.split(';')[0]??''
  return {status:res.status,cookie,body:await res.json<any>()}
}

test('accounts created with the original password settings can still sign in',async()=>{
  await call('setup',admin)
  await env.DB.prepare('UPDATE accounts SET hash=?,salt=? WHERE login=?')
    .bind('EJaOfEk2kBfpDBJV9RrIQ+NgNZsWXXBGqGFdNcSxdwY=','legacy-test-salt',admin.login).run()
  expect((await call('sessions',{login:admin.login,password:'wrong'})).status).toBe(401)
  expect((await call('sessions',{login:admin.login,password})).cookie).toBeTruthy()
})

test('test_limited_officer',async()=>{
  const root=await call('setup',admin)
  expect(root.status).toBe(200)
  const officer={name:'Officer',login:'0017',role:'officer',groups:['1'],active:true,password}
  expect((await call('accounts',{...officer,groups:undefined},root.cookie)).status).toBe(422)
  const saved=await call('accounts',officer,root.cookie,'POST','create')
  expect(saved.status).toBe(200)
  expect((await call('accounts',officer,root.cookie,'POST','create')).body).toEqual(saved.body)
  const {cookie,body}=await call('sessions',{login:'0017',password})
  expect(body.user.login).toBe('0017')
  expect(await env.DB.prepare('SELECT attempts FROM login_attempts').first('attempts')).toBe(0)
  const {authorize,user}=await import('../services')
  const actor=await user(request('session',undefined,cookie),bindings)
  authorize(actor,'check','1')
  expect(()=>authorize(actor,'read','2')).toThrow()
  expect(()=>authorize(actor,'pay','1')).toThrow()
  expect((await call('accounts',undefined,cookie)).status).toBe(403)
  const {record,first}=await import('../../core/services')
  await record(env.DB,{actor:actor.id,scope:'test',key:'record',payload:{},id:'1',version:1,changes:[]},()=>[])
  const path='accounts/'+saved.body.id
  expect((await call(path,{role:'viewer',version:1},root.cookie,'PATCH')).status).toBe(422)
  expect((await call(path,{active:false,version:1},root.cookie,'PATCH')).status).toBe(200)
  expect((await call('session',undefined,cookie)).body.user).toBeNull()
  expect(await first(env.DB,"SELECT name FROM accounts a JOIN revisions r ON a.id=r.actor WHERE r.scope='test'"))
    .toEqual({name:'Officer'})
  const result=await call('accounts',undefined,root.cookie)
  expect(result.body.accounts).toContainEqual(expect.objectContaining({name:'Officer',active:false}))
  expect(JSON.stringify(result.body)).not.toContain('hash')
})

test('one administrator wins setup and cannot disable the last admin',async()=>{
  expect((await call('setup',{...admin,secret:'wrong'})).status).toBe(403)
  const attempts=await Promise.all([call('setup',admin),call('setup',{...admin,login:'002'})])
  expect(attempts.map(x=>x.status).sort()).toEqual([200,409])
  const {cookie,body}=attempts.find(x=>x.status===200)!
  expect((await call('accounts/'+body.user.id,{version:1,active:false},cookie,'PATCH')).status).toBe(409)
  expect((await call('sessions',undefined,cookie,'DELETE')).status).toBe(200)
  expect((await call('session',undefined,cookie)).body.user).toBeNull()
})

test('setup replay returns a receipt without another session',async()=>{
  const setup=(data:unknown)=>call('setup',data,'','POST','setup-key')
  const created=await setup(admin)
  const retry=await setup(admin)
  expect(retry.status).toBe(200)
  expect(retry.body.id).toBe(created.body.user.id)
  expect(retry.cookie).toBe('')
  expect((await setup({...admin,name:'Changed'})).status).toBe(409)
  const path='accounts/'+created.body.user.id
  expect((await call(path,{role:'officer',version:1,permissions:['read']},created.cookie,'PATCH')).status).toBe(422)
})

test('sample or short setup secrets cannot activate a fresh installation',async()=>{
 for(const secret of ['','admin','replace-with-a-long-random-private-value']){
  const response=await worker.fetch(request('setup',{...admin,secret}),{DB:env.DB,BOOTSTRAP_SECRET:secret})
  expect(response.status).toBe(403)
 }
})

test('expired sessions cannot read accounts or open a semester',async()=>{
 const {cookie}=await call('setup',admin)
 await env.DB.prepare('UPDATE sessions SET expires=0').run()
 expect((await call('session',undefined,cookie)).body.user).toBeNull()
 expect((await call('accounts',undefined,cookie)).status).toBe(401)
 expect((await call('terms',{year:'2026',semester:'1'},cookie)).status).toBe(401)
})

test('boot=1 returns terms and department in one round trip only when signed in',async()=>{
 const anon=await call('session?boot=1')
 expect(anon.body).toEqual({setup:true,user:null})
 expect(anon.body).not.toHaveProperty('terms')
 expect(anon.body).not.toHaveProperty('department')
 const setupRes=await call('setup?boot=1',admin)
 expect(setupRes.status).toBe(200)
 expect(setupRes.body.terms).toEqual([])
 expect(setupRes.body.department).toBe('Computer Engineering')
 expect((await call('session?boot=1',undefined,setupRes.cookie)).body).toMatchObject({
  setup:false,user:{login:'001'},terms:[],department:'Computer Engineering'
 })
 // Existing callers without ?boot=1 keep the original shape
 expect(Object.keys((await call('session',undefined,setupRes.cookie)).body).sort()).toEqual(['setup','user'])
 const officer={name:'Officer',login:'0017',role:'officer',groups:['1'],active:true,password}
 expect((await call('accounts',officer,setupRes.cookie,'POST')).status).toBe(200)
 const offSignIn=await call('sessions?boot=1',{login:'0017',password})
 expect(offSignIn.body.terms).toEqual([])
 expect(offSignIn.body).not.toHaveProperty('department')
 expect((await call('sessions',{login:'0017',password})).body).not.toHaveProperty('terms')
})
