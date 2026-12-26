import type { Change } from './models'

export class HttpError extends Error {
  status:number
  constructor(status:number, message:string) { super(message); this.status=status }
}
export function error(status:number,message:string):never { throw new HttpError(status,message) }
export function sql(db:D1Database,query:string,...args:unknown[]) {
  const statement=db.prepare(query)
  return args.length ? statement.bind(...args) : statement
}
export const sqlUuid="lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-8'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))"
export function first<T>(db:D1Database,query:string,...args:unknown[]) {
  return sql(db,query,...args).first<T>()
}
export async function all<T>(db:D1Database,query:string,...args:unknown[]) {
  return (await sql(db,query,...args).all<T>()).results
}
type Guard = D1PreparedStatement & { readonly __guard: unique symbol }
const guards = new WeakSet<D1PreparedStatement>()
export function guard(db:D1Database,condition:string,...args:unknown[]):Guard {
  const statement=sql(db,'INSERT INTO preconditions SELECT 0 WHERE NOT COALESCE(('+condition+'),0)',...args)
  guards.add(statement)
  return statement as Guard
}

function json(value:unknown) {
  return JSON.stringify(value,(_,v)=>v && typeof v==='object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v) ?? 'null'
}
export async function digest(value:unknown) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(json(value)))
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
}
export async function rateLimit(db:D1Database,table:'login_attempts'|'lookup_limits',
  buckets:readonly (readonly [unknown,number,number])[],now:number,message:string) {
  const keys=await Promise.all(buckets.map(([key])=>digest(key)))
  const results=await db.batch([
    sql(db,`DELETE FROM ${table} WHERE expires<=?`,now),
    ...buckets.map(([,,ttl],i)=>sql(db,`INSERT INTO ${table}(bucket,expires,attempts) VALUES (?,?,1)
      ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts`,keys[i],now+ttl))
  ])
  for(let i=0;i<buckets.length;i++) {
    const row=results[i+1].results[0] as {attempts:number}|undefined
    if(!row||row.attempts>buckets[i][1]) error(429,message)
  }
}
// Only domain fields belong in history. Never serialize arbitrary payload keys.
const auditFields=new Set([
  'department','zone','windows','title','groups','sessions','uniform','rates','student','checkpoints',
  'AM_IN','AM_OUT','PM_IN','PM_OUT','UNIFORM','FLAT',
  'id','name','v','version','settings','state','active','status','role','group','year','officer',
  'personId','termId','dayId','checkpointId','groupId','semester','academicYear','studentNumber',
  'date','am','pm','checked','locked','mode','kind','count','amount','amountCents','balance',
  'component','reference','reason','remarks','permission','enabled','revisionId','receiptId','action','value','source'
])
function project(value:unknown):unknown {
  if(Array.isArray(value)) return value.map(project)
  if(!value || typeof value!=='object') return value
  return Object.fromEntries(Object.entries(value)
    .filter(([key])=>auditFields.has(key)).map(([key,v])=>[key,project(v)]))
}
function audit(value:unknown) { return JSON.stringify(project(value)) ?? 'null' }

type RequestInfo={actor:string,scope:string,key:string,payload:unknown}
type Receipt={id:string,version:number,revisionId:string}
type Mutation=RequestInfo & {changes:Change[],id:string,version:number}

// Call after authorization. Payload includes the operation, target and expected versions.
export async function replay(db:D1Database,input:RequestInfo):Promise<Receipt|null> {
  const {actor,scope,key,payload}=input
  if(typeof key!=='string' || !key.trim() || key.length>128) error(422,'Invalid request key')
  const row=await first<Receipt & {digest:string}>(db,`SELECT resource_id AS id, version,
    revision_id AS revisionId, digest FROM revisions WHERE actor=? AND scope=? AND request_key=?`,actor,scope,key)
  if(!row) return null
  if(row.digest!==await digest(payload)) error(409,'Request key already used')
  return {id:row.id,version:row.version,revisionId:row.revisionId}
}
export async function record(db:D1Database,input:Mutation,
  build:(revisionId:string)=>D1PreparedStatement[]):Promise<Receipt> {
  const saved=await replay(db,input)
  if(saved) return saved
  const {actor,scope,key,payload,id,version,changes}=input
  const revisionId=crypto.randomUUID()
  const revision=sql(db,`INSERT INTO revisions
    (revision_id,scope,seq,actor,request_key,digest,resource_id,version)
    SELECT ?,?,COALESCE(MAX(seq),0)+1,?,?,?,?,? FROM revisions WHERE scope=?`,
    revisionId,scope,actor,key,await digest(payload),id,version,scope)
  // A batch import can affect thousands of cells. Use one D1 statement
  // instead of consuming a query per change. Keep serialized nulls intact.
  const rows=changes.map(({kind,id,before,after})=>[kind,id,audit(before),audit(after)])
  const history=rows.length?[sql(db,`INSERT INTO changes
    SELECT ?,CAST(j.key AS INTEGER),json_extract(j.value,'$[0]'),json_extract(j.value,'$[1]'),
      json_extract(j.value,'$[2]'),json_extract(j.value,'$[3]') FROM json_each(?) j`,revisionId,JSON.stringify(rows))]:[]
  const statements=[revision,...history,...build(revisionId)]
  try { await db.batch(statements) }
  catch(e) {
    const concurrent=await replay(db,input)
    if(concurrent) return concurrent
    if(/stale_state|UNIQUE constraint failed/i.test(String(e))) error(409,'State changed. Refresh and retry.')
    throw e
  }
  return {id,version,revisionId}
}

type Operation={op:string, actor:string, scope:string, manifest:string[]}
export async function stage(db:D1Database,operation:Operation,part:number,data:unknown) {
  const {op,actor,scope,manifest}=operation
  const hash=await digest(data)
  if(!Number.isSafeInteger(part) || manifest[part]!==hash || json(data).length>64000) error(422,'Invalid part')
  try {
    await db.batch([
      sql(db,'INSERT INTO operations VALUES (?,?,?,?,NULL) ON CONFLICT(op) DO NOTHING',op,actor,scope,json(manifest)),
      guard(db,'EXISTS(SELECT 1 FROM operations WHERE op=? AND actor=? AND scope=? AND manifest=? AND published IS NULL)',
        op,actor,scope,json(manifest)),
      sql(db,'INSERT INTO chunks VALUES (?,?,?,?) ON CONFLICT(op,part) DO NOTHING',op,part,hash,json(data))
    ])
  } catch(e) {
    if(String(e).includes('stale_state')) error(409,'Operation changed')
    throw e
  }
}

// Include in record() with the feature's resource version and access checks.
export function publish(db:D1Database,operation:Operation,revisionId:string,versionGuard:Guard,...more:Guard[]) {
  if(![versionGuard,...more].every(g=>guards.has(g))) error(422,'Resource version check required')
  const {op,actor,scope,manifest}=operation
  return [
    versionGuard,...more,
    guard(db,`EXISTS(SELECT 1 FROM operations o JOIN revisions r ON r.actor=o.actor AND r.scope=o.scope
      WHERE r.revision_id=? AND o.op=? AND o.actor=? AND o.scope=? AND o.manifest=? AND o.published IS NULL
      AND json_array_length(o.manifest)>0 AND NOT EXISTS (
        SELECT 1 FROM json_each(o.manifest) m LEFT JOIN chunks c ON c.op=o.op AND c.part=m.key
        WHERE c.digest IS NULL OR c.digest IS NOT m.value))`,revisionId,op,actor,scope,json(manifest)),
    sql(db,'UPDATE operations SET published=? WHERE op=?',revisionId,op)
  ]
}
