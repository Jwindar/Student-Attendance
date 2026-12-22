import {accessGuard,admin,authorize,user} from '../accounts/services'
import type {Env} from '../core/models'
import {digest,error,first,guard,record,replay,sql,sqlUuid} from '../core/services'
import {term,writable,writeGuard} from '../terms/services'
import {configure,configureDay,day,days,label,object,settings} from './services'
import type {Day,Input} from './models'

const json=JSON.stringify
const sameSettings='COALESCE((SELECT version FROM settings WHERE id=1),0)=?'
function saveDay(db:D1Database,next:Day,before?:Day){
 const {id,term_id,date,title,groups,sessions,uniform,mode,rates,zone,windows,version}=next
 const values=[date,title,json(groups),json(sessions),Number(uniform),mode,json(rates),zone,json(windows),version]
 const batch=[before?
   sql(db,'UPDATE days SET date=?,title=?,groups=?,sessions=?,uniform=?,mode=?,rates=?,zone=?,windows=?,version=? WHERE id=?',...values,id):
   sql(db,"INSERT INTO days(date,title,groups,sessions,uniform,mode,rates,zone,windows,version,id,term_id,state) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'open')",...values,id,term_id)]
 if(!before){
   for(const c of next.checkpoints) batch.push(sql(db,'INSERT INTO checkpoints VALUES(?,?,?)',c.id,id,c.kind))
   batch.push(sql(db,`INSERT INTO eligibility(id,term_id,day_id,person_id,group_id,officer)
     SELECT ${sqlUuid},term_id,?,person_id,group_id,officer FROM memberships
     WHERE term_id=? AND group_id IN (SELECT value FROM json_each(?))`,id,term_id,json(groups)))
 }
 return batch
}

type Correction={version:number,personId:string,group:string,officer:number,active:boolean,reason:string,membership:number}
async function preview(db:D1Database,actor:string,before:Day,input:Input,key:string){
 const hash=await digest(input)
 async function receipt(){
   const row=await first<{token:string,digest:string,group_id:string,maximum:number,active:number}>(db,
     'SELECT token,digest,group_id,maximum,active FROM eligibility_previews WHERE actor=? AND day_id=? AND request_key=?',
     actor,before.id,key)
   if(!row) return null
   if(row.digest!==hash) error(409,'Request key already used')
   const {token,group_id:group,maximum,active}=row
   return {token,group,maximum,before:active?0:maximum,after:active?maximum:0}
 }
 const saved=await receipt()
 if(saved) return saved
 if(before.state==='finalized'||input.version!==before.version) error(409,'Day unavailable or changed')
 const personId=label(input.person),reason=label(input.reason,500)
 const active=input.eligible
 if(typeof active!=='boolean') error(422,'Specify eligibility')
 const member=await first<{group_id:string,officer:number,active:number,version:number}>(db,
   `SELECT coalesce(e.group_id,m.group_id) group_id,coalesce(e.officer,m.officer) officer,
    coalesce(e.active,0) active,m.version FROM memberships m LEFT JOIN eligibility e
    ON e.person_id=m.person_id AND e.day_id=? WHERE m.term_id=? AND m.person_id=?`,before.id,before.term_id,personId)
 if(!member||!before.groups.includes(member.group_id)) error(422,'Person outside selected groups')
 if(!!member.active===active) error(409,'Eligibility already matches')
 const data:Correction={version:before.version,personId,reason,active,group:member.group_id,
   officer:member.officer,membership:member.version}
 const token=crypto.randomUUID(),now=Date.now()
 const maximum=before.maximum[member.officer?'officer':'student']
 await db.batch([sql(db,'UPDATE eligibility_previews SET data=NULL WHERE expires<=? AND data IS NOT NULL',now),
   sql(db,`INSERT INTO eligibility_previews(token,actor,day_id,data,expires,request_key,digest,group_id,maximum,active)
     VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(actor,day_id,request_key) DO NOTHING`,
     token,actor,before.id,json(data),now+300000,key,hash,data.group,maximum,Number(active))])
 return receipt()
}

export async function events(req:Request,env:Env,path:string){
 const db=env.DB,actor=await user(req,env)
 const collection=path.match(/^\/terms\/([\w-]+)\/days$/)?.[1]
 const target=path.match(/^\/days\/([\w-]+)(?:\/(eligibility\/preview|eligibility\/confirm))?$/)
 const action=target?.[2]
 authorize(actor,'read')
 if(req.method==='GET'){
   if(path==='/settings') return settings(db)
   if(!collection) error(404,'Unknown route')
   await term(db,collection)
   const rows=await days(db,collection)
   return {days:actor.groups.length?rows.map(d=>({...d,groups:d.groups.filter(g=>actor.groups.includes(g))})).filter(d=>d.groups.length):rows}
 }
 admin(actor)
 if(actor.groups.length) error(403,'Unrestricted administrator required')
 const allowed=path==='/settings'?['PUT']:target&&!action?['PATCH','DELETE']:['POST']
 if(!allowed.includes(req.method)) error(404,'Unknown route')
 const input=object(await req.json())
 const info={actor:actor.id,scope:'events',key:req.headers.get('Idempotency-Key')??'',payload:{path,input}}
 const saved=await replay(db,info)
 if(saved) return saved
 if(req.method==='DELETE'&&target&&!action){
   const before=await day(db,target[1])
   await writable(db,before.term_id)
   if(input.version!==before.version) error(409,'Day changed')
   const reason=label(input.reason,500)
   const locked=await first(db,`SELECT 1 FROM allocations a JOIN obligations o ON o.id=a.obligation_id WHERE o.day_id=?
     UNION ALL SELECT 1 FROM carry_links c JOIN obligations o ON o.id=c.obligation_id WHERE o.day_id=? LIMIT 1`,
     before.id,before.id)
   if(locked) error(409,'Cannot delete an event with payment receipts or carried-over balances')
   return record(db,{...info,id:before.id,version:before.version+1,changes:[{kind:'day',id:before.id,before,after:{action:'delete',reason,termId:before.term_id}}]},revision=>[
     accessGuard(db,actor),
     writeGuard(db,before.term_id),
     guard(db,'EXISTS(SELECT 1 FROM days WHERE id=? AND version=?)',before.id,before.version),
     guard(db,'NOT EXISTS(SELECT 1 FROM allocations a JOIN obligations o ON o.id=a.obligation_id WHERE o.day_id=?)',before.id),
     guard(db,'NOT EXISTS(SELECT 1 FROM carry_links c JOIN obligations o ON o.id=c.obligation_id WHERE o.day_id=?)',before.id),
     // Keep the deleted data needed to reconstruct earlier sheets in the same transaction.
     sql(db,`UPDATE changes SET before_json=json_set(before_json,
       '$.eligible',(SELECT json_group_array(json_array(person_id,day_id,officer,active))
         FROM eligibility WHERE day_id=?),
       '$.postings',(SELECT json_group_array(json_array(person_id,revision_id,amount)) FROM (
         SELECT person_id,revision_id,amount FROM obligations WHERE day_id=?
         UNION ALL SELECT o.person_id,a.revision_id,a.amount FROM adjustments a
         JOIN obligations o ON o.id=a.obligation_id WHERE o.day_id=?)))
       WHERE revision_id=? AND ordinal=0`,before.id,before.id,before.id,revision),
     sql(db,'DELETE FROM adjustments WHERE obligation_id IN (SELECT id FROM obligations WHERE day_id=?)',before.id),
     sql(db,'DELETE FROM obligations WHERE day_id=?',before.id),
     sql(db,'DELETE FROM cells WHERE day_id=?',before.id),
     sql(db,'DELETE FROM billing_previews WHERE day_id=?',before.id),
     sql(db,'DELETE FROM import_previews WHERE day_id=?',before.id),
     sql(db,'DELETE FROM appeal_images WHERE appeal_id IN (SELECT id FROM appeals WHERE day_id=?)',before.id),
      sql(db,'DELETE FROM appeals WHERE day_id=?',before.id),
      sql(db,'DELETE FROM eligibility_previews WHERE day_id=?',before.id),
     sql(db,'DELETE FROM eligibility WHERE day_id=?',before.id),
     sql(db,'DELETE FROM checkpoints WHERE day_id=?',before.id),
     sql(db,'DELETE FROM days WHERE id=?',before.id)
   ])
 }
 const batch:D1PreparedStatement[]=[accessGuard(db,actor)]
 if(path==='/settings'){
   const before=await settings(db)
   if(input.version!==before.version) error(409,'Settings changed')
   const after=configure(input,before)
   batch.push(guard(db,sameSettings,before.version),sql(db,`INSERT INTO settings VALUES(1,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET department=excluded.department,zone=excluded.zone,windows=excluded.windows,
     rates=excluded.rates,version=excluded.version`,after.department,after.zone,json(after.windows),json(after.rates),after.version))
   return record(db,{...info,id:'settings',version:after.version,changes:[{kind:'settings',id:'settings',before,after}]},()=>batch)
 }
 const before=target?await day(db,target[1]):undefined
 const termId=before?.term_id??collection??error(404,'Unknown route')
 await writable(db,termId)
 batch.push(writeGuard(db,termId))
 if(before){
   const {id,version,state}=before
   if(action==='eligibility/preview') return preview(db,actor.id,before,input,info.key)
   if(state==='finalized'||(action!=='eligibility/confirm'&&input.version!==version)) error(409,'Day finalized or changed')
   batch.push(guard(db,'EXISTS(SELECT 1 FROM days WHERE id=? AND version=? AND state=?)',id,version,state))
   if(action){
     const token=label(input.token)
     const row=await first<{data:string}>(db,'SELECT data FROM eligibility_previews WHERE token=? AND actor=? AND day_id=? AND data IS NOT NULL AND expires>?',token,actor.id,id,Date.now())
     if(!row) error(409,'Preview expired')
     const data:Correction=JSON.parse(row.data)
     if(data.version!==version) error(409,'Day changed')
     batch.push(guard(db,'EXISTS(SELECT 1 FROM memberships WHERE term_id=? AND person_id=? AND version=?)',termId,data.personId,data.membership),
       guard(db,`EXISTS(SELECT 1 FROM eligibility_previews WHERE token=? AND actor=? AND day_id=? AND data=?
         AND expires>CAST((julianday('now')-2440587.5)*86400000 AS INTEGER))`,token,actor.id,id,row.data),
       sql(db,'UPDATE eligibility_previews SET data=NULL WHERE token=?',token),
       sql(db,'UPDATE days SET version=version+1 WHERE id=?',id),
       sql(db,`INSERT INTO eligibility(id,term_id,day_id,person_id,group_id,officer,active)
         VALUES(?,?,?,?,?,?,?) ON CONFLICT(day_id,person_id) DO UPDATE SET active=excluded.active`,
         crypto.randomUUID(),termId,id,data.personId,data.group,data.officer,Number(data.active)))
     return record(db,{...info,id,version:version+1,changes:[{kind:'eligibility',id,
       before:{personId:data.personId,active:!data.active},after:data}]},()=>batch)
   }
 }
 const defaults=await settings(db)
 if(!before) batch.push(guard(db,sameSettings,defaults.version))
 const after=configureDay(input,termId,defaults,before)
 batch.push(...saveDay(db,after,before))
 return record(db,{...info,id:after.id,version:after.version,changes:[{kind:'day',id:after.id,before,after}]},()=>batch)
}
