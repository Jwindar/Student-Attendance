import {api,actions,btn,el,esc,field,form,modal,money,notify,select,show,stamp,table,title} from './ui'
import {admin,state as s,pages,saved} from './state'
import {tabs} from './roster'
import {grid} from './sheet'

let selected='',allRows=false,index=0,scope=''
pages.history=async v=>{
 const bar=tabs()
 const base='/terms/'+s.term.id+'/groups/'+s.group+'/history'
 if(scope!==base){scope=base;selected='';allRows=false}
 const data=await api(base+(selected?'?at='+selected:''))
 const versions=data.versions
 if(!v.isConnected)return
 v.innerHTML=title('Version history','Read-only preview',btn('Back to sheet','page:sheet'))+bar
 if(!versions.length){v.insertAdjacentHTML('beforeend','<p>No changes yet.</p>');return}
 const current=versions.find((r:any)=>r.id===selected)||versions[0]
 const changes=current.changes||data.changes||[]
 const changed=new Set<string>(changes.map((x:any)=>x.person+':'+x.checkpoint))
 const rows=data.sheet.rows.filter((p:any)=>allRows||!changes.some((c:any)=>c.person)||changes.some((x:any)=>x.person===p.id))
 let last=''
 const side=versions.map((r:any)=>{
 const date=new Date(r.time).toLocaleDateString()
 const heading=last===date?'':'<div class="eyebrow">'+esc(date)+'</div>'
 last=date
 return heading+`<button type="button" class="version ${current.id===r.id?'selected':''}" data-do="version:${esc(r.id)}" data-search="${esc([r.actor,r.source,r.action,r.time].join(' ').toLowerCase())}"><strong>${esc(stamp(r.time))}</strong><small>${esc(r.actor)} · ${esc(r.source||r.action)}</small>${r.id===versions[0].id?'<small>Current version</small>':''}</button>`
 }).join('')
 const canRestore=admin()&&current.id!==versions[0].id&&s.term.state==='open'
 const nav=btn('Previous','prev')+btn('Next','next')+btn(allRows?'Changed rows':'All rows','toggleRows')
 v.insertAdjacentHTML('beforeend',`<div class="history"><div class="stack" style="align-content:start;min-width:0"><div class="spread"><h3>${esc(stamp(current.time))}</h3>${canRestore?btn('Restore this version','restore:'+current.id,'primary'):''}</div>
 <div class="row">${nav}<small>${data.sheet.rows.length-rows.length} unchanged rows hidden</small></div>
 ${grid({...data.sheet,rows},false,'',changed)}
 <details><summary>Edits (${changes.length})</summary>${table(['Student','Check','Before','After'],changes.map((x:any)=>[x.name||x.person,x.kind||x.checkpoint,x.before?.value||x.before,x.after?.value||x.after].map(esc)))}</details>
 </div><section class="card stack timeline"><input id="filterHistory" type="search" placeholder="Filter by editor or action" aria-label="Filter versions">${side}</section></div>`)
 const update=()=>pages.history(v)
 el<HTMLInputElement>('#filterHistory').oninput=e=>v.querySelectorAll<HTMLElement>('.version').forEach(b=>b.hidden=!b.dataset.search!.includes((e.target as HTMLInputElement).value.toLowerCase()))
 actions.version=id=>{selected=id;index=0;return update()}
 actions.toggleRows=()=>{allRows=!allRows;return update()}
 const move=(step:number)=>{
 const cells=v.querySelectorAll<HTMLElement>('.changed')
 if(!cells.length)return notify('No cell edits in this version')
 index=(index+step+cells.length)%cells.length
 cells.forEach(c=>c.classList.remove('currentChange'))
 cells[index].classList.add('currentChange')
 cells[index].scrollIntoView({block:'center',inline:'center'})
 }
 actions.prev=()=>move(-1);actions.next=()=>move(1)
 actions.restore=async id=>{
 const path='/history/'+id+'/restore/'
 const result=await api(path+'preview',{term:s.term.id,group:s.group})
 form('Review restoration','<p>'+esc(result.count)+' checks to restore · '+esc(result.skipped)+' skipped · Estimated change '+money(result.delta)+'</p><p>Restoring creates a new revision. Receipts are preserved.</p>'+field('reason','Reason for restoring'),'Restore',async d=>{
 await api(path+'confirm',{token:result.token,reason:d.reason});selected='';await saved('Version restored')
 })
 }
}