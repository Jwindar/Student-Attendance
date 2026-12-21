import type {Env} from '../core/models'
import {error,first,guard,record,replay,sql} from '../core/services'
import {authorize,user} from '../accounts/services'
import {writable} from '../terms/services'
import {object,label} from '../events/services'
import type {Ledger} from './models'
import {allocate,allocations,bump,history,ledger} from './services'

export async function collections(req:Request,env:Env,path:string){
 const db=env.DB,actor=await user(req,env)
 authorize(actor,'finance')
 if(req.method==='POST') authorize(actor,'pay')
 const [,kind,id,,person]=path.split('/')
 const reversing=kind==='receipts'
 const target=reversing?await first<Ledger>(db,
   'SELECT term_id term,person_id person FROM receipts WHERE id=?',id):{term:id,person}
 if(!target) error(404,'Unknown receipt')
 const account=await ledger(db,actor,target)
 if(req.method==='GET'&&!reversing){
   return {version:account.version,due:account.due,credit:account.credit,receipts:await history(db,target)}
 }
 if(req.method!=='POST') error(404,'Unknown route')
 const input=object(await req.json())
 const info={actor:actor.id,scope:'collections',key:req.headers.get('Idempotency-Key')??'',payload:{path,input}}
 const prior=await replay(db,info)
 if(prior) return reversing?prior:{...prior,allocations:await allocations(db,prior.id)}
 if(input.version!==account.version) error(409,'Ledger changed. Refresh and retry.')
 await writable(db,target.term)
 const resource=crypto.randomUUID()
 if(reversing){
   const reason=label(input.reason,500)
   const changes=[{kind:'reversal',id:resource,before:null,after:{receiptId:id,reason}}]
   return record(db,{...info,id:resource,version:1,changes},revision=>[
     ...account.locks(),
     guard(db,`NOT EXISTS(SELECT 1 FROM allocations a JOIN obligations o ON o.id=a.obligation_id
       JOIN terms t ON t.id=o.collection_term_id WHERE a.receipt_id=? AND t.state<>'open')`,id),
     sql(db,`INSERT INTO reversals(id,receipt_id,actor_id,reason,revision_id)
       VALUES(?,?,?,?,?)`,resource,id,actor.id,reason,revision),
     bump(db,id)
   ])
 }
 const {amount}=input,reference=label(input.reference),time=label(input.collectedAt,40)
 if(typeof amount!=='number'||!Number.isSafeInteger(amount)||amount<=0||amount>account.due)
   error(422,'Enter a positive amount within the outstanding balance')
 if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(time)||!Number.isFinite(Date.parse(time)))
   error(422,'Provide collection time with time zone')
 const collectedAt=new Date(time).toISOString()
 const changes=[{kind:'receipt',id:resource,before:null,after:{termId:id,personId:person,amount,reference}}]
 const saved=await record(db,{...info,id:resource,version:1,changes},revision=>[
   ...account.locks(),
   sql(db,`INSERT INTO receipts(id,term_id,person_id,actor_id,amount,reference,collected_at,revision_id)
     VALUES(?,?,?,?,?,?,?,?)`,resource,id,person,actor.id,amount,reference,collectedAt,revision),
   ...allocate(db,target,resource,amount),bump(db,resource)
 ])
 return {...saved,allocations:await allocations(db,saved.id)}
}
