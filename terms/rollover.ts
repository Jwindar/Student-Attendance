import type {Actor} from '../accounts/models'
import type {Change} from '../core/models'
import {admin,authorize,accessGuard} from '../accounts/services'
import {all,first,digest,error,guard,record,replay,sql} from '../core/services'
import {label,writable} from './services'
import type {Term} from './models'

type Options={year:string,semester:string,active:boolean,copy:boolean,promote:boolean,
 retainOfficers:boolean,carry:boolean,includeGraduates:boolean,debtors?:string[],graduates?:string[]}
type Preview={token:string,digest:string,options:string,stamp:string,summary:string,expires:number}
type Fourth={id:string,name:string,number:string,officer:number}
type Debtor={id:string,name:string,number:string,balance:number,graduate:number}

// Replacing one student with another can leave version sums unchanged.
// Include the semester revision and outgoing transfers in the preview guard.
const snapshot=`SELECT json_array(t.version,
 (SELECT max(seq) FROM revisions WHERE scope=t.id),
 (SELECT sum(version) FROM memberships WHERE term_id=t.id),
 (SELECT sum(version) FROM obligations WHERE collection_term_id=t.id),
 (SELECT count(*) FROM carry_links WHERE from_term_id=t.id),
 (SELECT json_array(id,version) FROM terms WHERE active=1)) stamp
 FROM terms t WHERE t.id=? AND t.state='open'`
const unchanged=(db:D1Database,source:string,stamp:string)=>
 guard(db,'('+snapshot+')=?',source,stamp)

function options(input:Record<string,unknown>):Options{
 const flag=(key:string)=>{
   const v=input[key]
   if(v===undefined) return false
   if(typeof v!=='boolean') error(422,'Expected a boolean option')
   return v
 }
 function ids(key:string){
   const list=input[key]
   if(list===undefined) return undefined
   if(!Array.isArray(list)||list.some(id=>typeof id!=='string')||new Set(list).size!==list.length)
     error(422,'Invalid '+key+' selection')
   return list as string[]
 }
 return {year:label(input.year),semester:label(input.semester),active:flag('active'),copy:flag('copy'),
   promote:flag('promote'),retainOfficers:input.retainOfficers===undefined||flag('retainOfficers'),carry:flag('carry'),
   includeGraduates:flag('includeGraduates'),debtors:ids('debtors'),graduates:ids('graduates')}
}

async function summarize(db:D1Database,source:string,o:Options){
 if(await first(db,'SELECT id FROM terms WHERE year=? AND semester=?',o.year,o.semester))
   error(409,'Term already exists')
 const {members}=(await first<{members:number}>(db,
   'SELECT count(*) members FROM memberships WHERE term_id=?',source))!
 const graduating=new Set(o.graduates)
 const seniors=o.copy&&o.promote?await all<Fourth>(db,`SELECT m.person_id id,m.name,m.number,m.officer
   FROM memberships m WHERE m.term_id=? AND m.year=4`,source):[]
 const fourthYears=seniors.map(row=>({...row,officer:!!row.officer,graduate:graduating.has(row.id)}))
 if(fourthYears.filter(row=>row.graduate).length!==graduating.size) error(422,'Choose only fourth years during promotion')
 const rows=await all<Debtor>(db,`SELECT b.person_id id,coalesce(m.number,c.number) number,coalesce(m.name,c.name) name,
   sum(b.outstanding) balance,m.year IS NULL graduate
   FROM balances b LEFT JOIN carried_people c ON c.term_id=b.collection_term_id AND c.person_id=b.person_id
   LEFT JOIN memberships m
   ON m.person_id=b.person_id AND m.term_id=b.collection_term_id
   WHERE b.collection_term_id=? AND b.outstanding>0 GROUP BY b.person_id`,source)
 const selected=o.debtors && new Set(o.debtors)
 const debtors=rows.map(row=>({...row,graduate:!!row.graduate||graduating.has(row.id),selected:selected?.has(row.id)??true}))
   .filter(row=>o.carry&&(!row.graduate||o.includeGraduates))
 const chosen=debtors.filter(row=>row.selected)
 if(selected && selected.size!==chosen.length) error(422,'Unknown or excluded debtor')
 const balance=chosen.reduce((n,row)=>n+row.balance,0)
 const graduates=graduating.size
 return {people:o.copy?members-graduates:0,graduates,balance,debtors,fourthYears,
   excludedCount:rows.length-chosen.length,excludedBalance:rows.reduce((n,row)=>n+row.balance,0)-balance}
}

// Store the preview in bounded chunks in the same batch as its version stamp.
// A concurrent retry that lost the request-key race has no matching token.
function choices(db:D1Database,token:string,kind:'fourthYears'|'debtors',rows:{id:string}[]){
 const statements:D1PreparedStatement[]=[]
 let chunk:string[]=[]
 let size=0
 function flush(){
   if(!chunk.length) return
   statements.push(sql(db,`INSERT INTO rollover_choices(token,kind,person_id,chosen,detail)
     SELECT ?,?,j.value->>'id',j.value->>?,j.value FROM json_each(?) j
     WHERE EXISTS(SELECT 1 FROM rollover_previews WHERE token=?)`,
     token,kind,kind==='debtors'?'selected':'graduate','['+chunk.join(',')+']',token))
   chunk=[]
   size=0
 }
 const encoder=new TextEncoder()
 for(const row of rows){
   const text=JSON.stringify(row)
   const bytes=encoder.encode(text).length+1
   if(size+bytes>63000) flush()
   chunk.push(text)
   size+=bytes
 }
 flush()
 return statements
}

export async function rollover(req:Request,db:D1Database,actor:Actor,source:string,action:string){
 admin(actor)
 authorize(actor,'roster')
 authorize(actor,'finance')
 if(actor.groups.length) error(403,'All groups required')
 const input=await req.json<Record<string,unknown>>()
 if(!input||typeof input!=='object'||Array.isArray(input)) error(422,'Invalid rollover')
 const key=req.headers.get('Idempotency-Key')??''
 const info={actor:actor.id,key,scope:'rollover',payload:{source,action,input}}
 const saved=await replay(db,info)
 if(saved) return saved
 const previous=()=>first<Preview>(db,'SELECT * FROM rollover_previews WHERE actor=? AND request_key=?',actor.id,key)
 const hash=await digest(info.payload)
 async function result(row:Preview){
   if(row.digest!==hash||row.expires<=Date.now()) error(409,'Request key already used or expired')
   const rows=await all<{kind:'debtors'|'fourthYears',detail:string}>(db,
     "SELECT kind,detail FROM rollover_choices WHERE token=? ORDER BY detail->>'name',person_id",row.token)
   const lists={debtors:[] as unknown[],fourthYears:[] as unknown[]}
   for(const item of rows) lists[item.kind].push(JSON.parse(item.detail))
   return {token:row.token,...JSON.parse(row.summary),...lists}
 }
 const prior=await previous()
 if(prior) return result(prior)
 await writable(db,source)
 if(action==='preview'){
   const o=options(input)
   const state=await first<{stamp:string}>(db,snapshot,source)
   if(!state) error(409,'Term changed')
   const {debtors,fourthYears,...summary}=await summarize(db,source,o)
   const token=crypto.randomUUID()
   try{
     await db.batch([
       accessGuard(db,actor),unchanged(db,source,state.stamp),
       guard(db,"NOT EXISTS(SELECT 1 FROM revisions WHERE actor=? AND scope='rollover' AND request_key=?)",actor.id,key),
       sql(db,'DELETE FROM rollover_previews WHERE expires<=?',Date.now()),
       sql(db,`INSERT INTO rollover_previews VALUES(?,?,?,?,?,?,?,?,?)
         ON CONFLICT(actor,request_key) DO NOTHING`,token,actor.id,source,key,hash,
         JSON.stringify({...o,graduates:undefined,debtors:undefined}),state.stamp,JSON.stringify(summary),Date.now()+600000),
       ...choices(db,token,'fourthYears',fourthYears),...choices(db,token,'debtors',debtors)
     ])
   }catch(e){
     if(String(e).includes('stale_state')) error(409,'Term changed. Preview again.')
     throw e
   }
   return result((await previous())!)
 }
 if(typeof input.token!=='string') error(422,'Preview required')
 const row=await first<Preview>(db,`SELECT * FROM rollover_previews
   WHERE token=? AND actor=? AND term_id=? AND expires>?`,input.token,actor.id,source,Date.now())
 if(!row) error(409,'Preview unavailable')
 const o:Options=JSON.parse(row.options)
 const {people,balance}=JSON.parse(row.summary)
 const id=crypto.randomUUID(), version=1
 const next={id,year:o.year,semester:o.semester,active:Number(o.active),state:'open',version}
 const changes:Change[]=[{kind:'term',id,before:null,after:{...next,action:'rollover',source,count:people,balance}}]
 const old=o.active?await first<Term>(db,'SELECT * FROM terms WHERE active=1'):null
 if(old) changes.push({kind:'term',id:old.id,before:old,after:{...old,active:0,version:old.version+1}})
 return record(db,{...info,id,version,changes},revision=>{
   const batch:D1PreparedStatement[]=[
     accessGuard(db,actor),unchanged(db,source,row.stamp),
     guard(db,`EXISTS(SELECT 1 FROM rollover_previews WHERE token=?
       AND expires>(julianday('now')-2440587.5)*86400000)`,row.token),
     guard(db,'NOT EXISTS(SELECT 1 FROM rollover_previews WHERE actor=? AND request_key=?)',actor.id,key)
   ]
   if(old) batch.push(sql(db,'UPDATE terms SET active=0,version=version+1 WHERE id=?',old.id))
   batch.push(sql(db,'INSERT INTO terms(id,year,semester,active,state,version) VALUES(?,?,?,?,?,?)',
     id,o.year,o.semester,next.active,next.state,version))
   if(o.copy) batch.push(sql(db,`INSERT INTO memberships(term_id,person_id,year,officer,name,number,surname,given,middle)
     SELECT ?,person_id,min(year+?,4),officer*?,name,number,surname,given,middle FROM memberships
     WHERE term_id=? AND person_id NOT IN (
       SELECT person_id FROM rollover_choices WHERE token=? AND kind='fourthYears' AND chosen=1)
     `,id,Number(o.promote),Number(o.retainOfficers),source,row.token),
     guard(db,'(SELECT count(*) FROM memberships WHERE term_id=?)=?',id,people))
   // Destination is always a newly created term. Keep each original obligation
   // and its receipts intact, recording both sides of the cutover in one row.
   if(o.carry) batch.push(
     sql(db,`INSERT INTO carry_links(obligation_id,from_term_id,to_term_id,amount,paid,total,revision_id)
       SELECT id,collection_term_id,?,outstanding,paid,total,? FROM balances
       WHERE collection_term_id=? AND outstanding>0 AND person_id IN (
         SELECT person_id FROM rollover_choices WHERE token=? AND kind='debtors' AND chosen=1)`,id,revision,source,row.token),
     guard(db,'(SELECT coalesce(sum(amount),0) FROM carry_links WHERE to_term_id=?)=?',id,balance),
     sql(db,`UPDATE obligations SET collection_term_id=?,version=version+1
       WHERE collection_term_id=? AND id IN (SELECT obligation_id FROM carry_links WHERE to_term_id=?)`,id,source,id))
   batch.push(sql(db,"DELETE FROM rollover_choices WHERE token=?",row.token),
     sql(db,"UPDATE rollover_previews SET expires=0,options='{}',summary='{}' WHERE token=?",row.token))
   return batch
 })
}
