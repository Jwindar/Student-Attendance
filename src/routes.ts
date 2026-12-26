import {backup} from '../core/backups'
import {appeals} from '../appeals/views'
import {sharing} from '../sharing/views'
import {reports} from '../reports/views'
import {collections} from '../collections_app/views'
import {history} from '../history/views'
import {imports} from '../imports/views'
import {billing} from '../billing/views'
import {attendance} from '../attendance/views'
import { events } from '../events/views'
import { roster } from '../rosters/views'
import { terms } from '../terms/views'
import { accounts } from '../accounts/views'
import type { Env } from '../core/models'
import { error } from '../core/services'

export async function route(req:Request,env:Env,path:string):Promise<unknown> {
  if(req.method==='POST' && path==='/backup') return backup(req,env)
  if(req.method==='GET' && path==='/health') return {ok:true}
  if(/^\/(session|sessions|setup|accounts)(\/|$)/.test(path)) return accounts(req,env,path)
  if(/^\/terms(?:\/[\w-]+(?:\/(?:state|rollover\/(?:preview|confirm)))?)?$/.test(path)) return terms(req,env,path)
  if(/^\/terms\/[\w-]+\/roster(?:\/[\w-]+)?$/.test(path)) return roster(req,env,path)
  if(/^\/(settings|terms\/[\w-]+\/days|days\/[\w-]+(?:\/eligibility\/(?:preview|confirm))?)$/.test(path)) return events(req,env,path)
  if(/^\/(terms\/[\w-]+\/groups\/[\w-]+\/sheet|days\/[\w-]+\/checks)$/.test(path)) return attendance(req,env,path)
  if(/^\/days\/[\w-]+\/(?:finalize\/(?:preview|confirm)|reopen)$/.test(path)) return billing(req,env,path)
  if(/^\/(days\/[\w-]+\/imports(?:\/(preview|confirm))?|imports\/[\w-]+\/undo)$/.test(path)) return imports(req,env,path)
  if(/^\/(terms\/[\w-]+\/groups\/[\w-]+\/history(?:\/cell)?|history\/[\w-]+\/(?:undo|restore\/(?:preview|confirm)))$/.test(path)) return history(req,env,path)
  if(/^\/(terms\/[\w-]+\/people\/[\w-]+\/receipts|receipts\/[\w-]+\/reverse)$/.test(path)) return collections(req,env,path)
  if(/^\/terms\/[\w-]+\/(summary|export)$/.test(path)) return reports(req,env,path)
  if(/^\/(terms\/[\w-]+\/appeals|appeals\/[\w-]+(?:\/review)?)$/.test(path)) return appeals(req,env,path)
  if(/^\/(lookup(?:\/appeals)?$|s\/|shares\/|terms\/[\w-]+\/shares(?:\/|$))/.test(path)) return sharing(req,env,path)
  error(404,'Unknown route')
}
