import type { Env } from '../core/models'
import { all,digest,error,first,guard,record,replay,sql } from '../core/services'
import type { Term } from '../terms/models'
import { actions,defaults,type Row } from './models'
import { accessGuard,admin,bootData,current,derive,equal,profile,response,sessionKey,signIn,throttle,user } from './services'

function loginId(value:unknown){
  if(typeof value!=='string' || !/^[A-Za-z0-9-]{1,64}$/.test(value)) error(422,'Invalid ID number')
  return value
}
function subset(input:unknown,options:string[]){
  if(!Array.isArray(input)||input.some(v=>!options.includes(v))) error(422,'Invalid access settings')
  return [...new Set<string>(input)]
}
async function body(req:Request){
  const input=await req.json<Record<string,unknown>>()
  if(!input || typeof input!=='object'||Array.isArray(input)) error(422,'Invalid input')
  return input
}
export async function accounts(req:Request,env:Env,path:string) {
  const db=env.DB
  const method=req.method
  const empty=async()=>!await first(db,'SELECT 1 FROM accounts LIMIT 1')
  const boot=new URL(req.url).searchParams.get('boot')==='1'
  if(path==='/session' && method==='GET') {
    if(!boot) return {setup:await empty(),user:await current(req,env)}
    const key=await sessionKey(req)
    if(!key) return {setup:await empty(),user:null}
    const [hasAccount,userRes,termsRes,deptRes]=await db.batch([
      sql(db,'SELECT 1 FROM accounts LIMIT 1'),
      sql(db,`SELECT a.* FROM accounts a JOIN sessions s ON a.id=s.account
        WHERE s.digest=? AND s.expires>? AND a.active=1`,key,Date.now()),
      sql(db,'SELECT * FROM terms ORDER BY active DESC,year DESC,semester DESC'),
      sql(db,'SELECT department FROM settings WHERE id=1')
    ])
    const row=userRes.results[0] as Row|undefined
    if(!row) return {setup:!hasAccount.results.length,user:null}
    const actor=profile(row)
    return {setup:false,user:actor,...bootData(actor,termsRes.results as Term[],deptRes.results[0] as {department:string}|undefined)}
  }
  if(path==='/sessions' && method==='DELETE'){
    await sql(db,'DELETE FROM sessions WHERE digest=?',await sessionKey(req)).run()
    return response(null)
  }
  if(path==='/sessions' && method==='POST'){
    const {login,password}=await body(req)
    const id=loginId(login)
    if(typeof password!=='string'||!password||password.length>256) error(401,'Invalid credentials')
    await throttle(req,db,id)
    const row=await first<Row>(db,'SELECT * FROM accounts WHERE login=?',id)
    const hash=await derive(password,row?.salt??'absent')
    if(!row || !row.active) error(401,'Invalid credentials')
    // Only untagged accounts can predate the change in iteration count.
    const valid=row.hash.startsWith('100000$') ? equal(row.hash,'100000$'+hash)
      : equal(row.hash,hash) || equal(row.hash,await derive(password,row.salt,600000))
    if(!valid) error(401,'Invalid credentials')
    return signIn(req,db,profile(row),boot)
  }
  const setup=path==='/setup' && method==='POST'
  const actor=setup?null:await user(req,env)
  if(actor) admin(actor)
  if(path==='/accounts' && method==='GET')
    return {accounts:(await all<Row>(db,'SELECT * FROM accounts ORDER BY name')).map(profile),actions,defaults}
  const target=method==='PATCH'?path.match(/^\/accounts\/([\w-]+)$/)?.[1]:undefined
  if(!target && !setup && !(path==='/accounts' && method==='POST')) error(404,'Unknown route')
  const input=await body(req)
  const key=req.headers.get('Idempotency-Key')??''
  let prior:{actor:string}|null=null
  if(setup){
    if(!await empty()){
      prior=await first(db,"SELECT actor FROM revisions WHERE scope='bootstrap' AND request_key=?",key)
      if(!prior) error(409,'Setup already completed')
    }
    await throttle(req,db,'setup')
    if(!env.BOOTSTRAP_SECRET || env.BOOTSTRAP_SECRET.trim().length<16 ||
      env.BOOTSTRAP_SECRET==='replace-with-a-long-random-private-value' || typeof input.secret!=='string' ||
      !equal(await digest(input.secret),await digest(env.BOOTSTRAP_SECRET))) error(403,'Invalid setup secret')
  }
  const existing=target?await first<Row>(db,'SELECT * FROM accounts WHERE id=?',target):null
  if(target && !existing) error(404,'Unknown account')
  const before=existing?profile(existing):null
  const id=target??prior?.actor??crypto.randomUUID()
  const principal=actor?.id??id
  const {password,secret,...fields}=input
  let salt=existing?.salt,hash=existing?.hash
  if(!existing || password!==undefined){
    if(typeof password!=='string'||password.length<15||password.length>256)
      error(422,'Use a password of 15 to 256 characters')
    // Stable and unique per creator/request, so retries can compare slow hashes.
    salt=await digest([principal,path,key])
    hash='100000$'+await derive(password,salt)
  }
  const info={actor:principal,scope:setup?'bootstrap':'accounts',key,payload:{path,fields,reset:password===undefined?null:hash}}
  const saved=await replay(db,info)
  if(saved) return saved
  if(existing && existing.version!==input.version) error(409,'Account changed')
  const login=loginId(fields.login??before?.login)
  const name=fields.name??before?.name
  const role=setup?'admin':fields.role??before?.role
  const active=setup?true:fields.active??before?.active??true
  if(typeof name!=='string'||!name.trim()||name.length>120||typeof active!=='boolean'||
    typeof role!=='string'||!Object.hasOwn(defaults,role)) error(422,'Invalid account')
  if(role!=='admin' && (!before||before.role==='admin') && !Array.isArray(fields.groups))
    error(422,'Choose the groups this account can access')
  if(before && before.role!==role && !Array.isArray(fields.permissions))
    error(422,'Confirm permissions when changing role')
  const groups=role==='admin'?[]:subset(fields.groups??before?.groups??[],['1','2','3','4','officers'])
  const permissions=role==='admin'?actions:subset(fields.permissions??
    (before?.role===role?before.permissions:defaults[role]),actions)
  const version=(before?.version??0)+1
  const after={id,login,name:name.trim(),role,groups,permissions,active,version}
  const values=[login,after.name,role,JSON.stringify(groups),JSON.stringify(permissions),Number(active),version,salt,hash,id]
  const receipt=await record(db,{...info,id,version,changes:[{kind:'account',id,before,after}]},()=>[
    actor?accessGuard(db,actor):guard(db,'NOT EXISTS(SELECT 1 FROM accounts)'),
    ...(existing?[
      guard(db,'(SELECT version FROM accounts WHERE id=?)=?',id,existing.version),
      sql(db,`UPDATE accounts SET login=?,name=?,role=?,groups=?,permissions=?,active=?,version=?,
        salt=?,hash=? WHERE id=?`,...values),
      sql(db,'DELETE FROM sessions WHERE account=?',id)
    ]:[sql(db,`INSERT INTO accounts(login,name,role,groups,permissions,active,version,salt,hash,id)
      VALUES (?,?,?,?,?,?,?,?,?,?)`,...values)]),
    guard(db,"EXISTS(SELECT 1 FROM accounts WHERE active=1 AND role='admin')")
  ])
  return setup?signIn(req,db,after,boot):receipt
}
