import {admin,authorize,user} from '../accounts/services'
import type {Env} from './models'
import {error,sql} from './services'

// Parent tables first. Historical users cannot sign in, and old request
// keys and payload digests have no use on an independent installation.
const tables=Object.entries({
 accounts:"id,'archived-'||id AS login,name,'viewer' AS role,'[]' AS groups,'[]' AS permissions,0 AS active,version,'' AS salt,'' AS hash",
 revisions:"revision_id,scope,seq,actor,revision_id AS request_key,'' AS digest,resource_id,version,created_at",
 changes:'revision_id,ordinal,kind,resource_id,before_json,after_json',
 settings:'id,department,zone,windows,rates,version',
 terms:'id,year,semester,active,state,version',
 people:'id,number,surname,given,middle,name,version',
 memberships:'term_id,person_id,year,officer,name,version,number,surname,given,middle',
 days:'id,term_id,date,title,groups,sessions,uniform,mode,rates,zone,windows,state,version,finalized_at',
 checkpoints:'id,day_id,kind',
 eligibility:'id,term_id,day_id,person_id,group_id,officer,active',
 cells:'day_id,eligibility_id,checkpoint_id,value,reason,version,revision_id',
 import_undos:'batch,revision,restored,conflicts',
 obligations:'id,term_id,day_id,person_id,component,group_id,collection_term_id,amount,version,revision_id',
 adjustments:'id,obligation_id,amount,revision_id',
 receipts:'id,term_id,person_id,actor_id,amount,reference,collected_at,revision_id',
 allocations:'receipt_id,obligation_id,amount',
 reversals:'id,receipt_id,actor_id,reason,revision_id',
 carried_people:'term_id,person_id,number,name',
 carry_links:'obligation_id,from_term_id,to_term_id,amount,paid,total,revision_id'
})
const limit=500

export async function backup(req:Request,env:Env){
 const actor=await user(req,env)
 admin(actor)
 if(actor.groups.length)error(403,'Full roster access required')
 for(const action of ['read','finance','export'])authorize(actor,action)
 const input=await req.json<{cursor:string,revision:string}>()
 if(typeof input?.cursor!=='string'||typeof input.revision!=='string'||
    (!!input.cursor!==!!input.revision)||input.cursor&&!/^\d+:\d+$/.test(input.cursor))
  error(422,'Invalid backup cursor')
 const [index,last]=(input.cursor||'0:0').split(':').map(Number)
 if(!tables[index]||!Number.isSafeInteger(last))error(422,'Invalid backup cursor')
 const [table,columns]=tables[index]
 // Every persisted domain write appends a revision. Read the watermark
 // and rows in the same transaction, including on the final page.
 const db=env.DB
 const [stamp,page]=await db.batch<Record<string,unknown>>([
  sql(db,'SELECT revision_id FROM revisions ORDER BY rowid DESC LIMIT 1'),
  sql(db,`SELECT rowid AS position,${columns} FROM ${table} WHERE rowid>? ORDER BY rowid LIMIT ?`,last,limit+1)
 ])
 const revision=String(stamp.results[0]?.revision_id??'empty')
 if(input.revision&&input.revision!==revision)error(409,'Records changed. Restart the backup.')
 const next=page.results.length>limit?index+':'+page.results[limit-1].position:
  index+1<tables.length?(index+1)+':0':''
 const rows=page.results.slice(0,limit).map(({position,...row})=>row)
 return {table,revision,next,rows}
}
