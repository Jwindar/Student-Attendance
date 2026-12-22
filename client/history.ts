import {api,actions,btn,el,esc,field,form,modal,money,notify,select,show,stamp,table,title,studentLabel} from './ui'
import {admin,state as s,pages,saved} from './state'
import {tabs} from './roster'
import {grid} from './sheet'
import {kindLabel} from './events'

function value(x:any){
 if(!x||typeof x!=='object')return x??'—'
 return x.value??x.status??x.name??x.title??x.state??x.groupId??'—'
}
let filters:Record<string,string>={}
let cursors:string[]=[]
let selected='',allRows=false,index=0,scope=''
pages.history=async v=>{
 const bar=tabs()
 const base='/terms/'+s.term.id+'/groups/'+s.group+'/history'
 if(scope!==base){scope=base;cursors=[];selected='';allRows=false;filters={}}
 const data=await api(base+'?'+new URLSearchParams({...filters,cursor:cursors.at(-1)||"",...(selected?{at:selected}:{})}))
 const versions=data.versions
 if(!v.isConnected)return
 v.innerHTML=title('Version history','Read-only preview',btn('Filters','filterLog')+btn('Back to sheet','page:sheet'))+bar
 actions.filterLog=async()=>{
 const sheet=await api(base.replace('/history','/sheet'))
 const all=[['','All']]
 form('History filters',select('day','Event',[...all,...sheet.days.map((d:any)=>[d.id,d.date+' · '+d.title])],filters.day)+select('person','Student',[...all,...sheet.rows.map((p:any)=>[p.id,studentLabel(p)])],filters.person)+field('date','Edit date (UTC)',filters.date,'date','')+select('source','Action',[...all,...['manual','import','restore','undo','appeal'].map(i=>[i,i])],filters.source)+btn('Clear filters','clearLog'),'Apply',async d=>{
 cursors=[];filters=Object.fromEntries(Object.entries(d).filter(([,value])=>!!value));selected='';modal.close();await pages.history(v)
 })
 }
 actions.clearLog=()=>{cursors=[];filters={};selected='';modal.close();return pages.history(v)}
 if(!versions.length){v.insertAdjacentHTML('beforeend','<p>No changes yet.</p>');return}
 const grouped:any[]=[]
 for(const r of versions){
  const prev=grouped.at(-1)
  if(prev&&prev.actorId===r.actorId){prev.earlier.push(r);continue}
  grouped.push({...r,earlier:[]})
 }
 const current=grouped.find((r:any)=>r.id===selected)||versions.find((r:any)=>r.id===selected)||grouped[0]
 const changes=current.changes||data.changes||[]
 const changed=new Set<string>(changes.map((x:any)=>x.person+':'+x.checkpoint))
 const rows=data.sheet.rows.filter((p:any)=>allRows||!changes.some((c:any)=>c.person)||changes.some((x:any)=>x.person===p.id))
 const button=(r:any)=>`<button type="button" class="version ${current.id===r.id?'selected':''}" data-do="version:${esc(r.id)}" data-search="${esc([r.actor,r.source,r.action,r.time].join(' ').toLowerCase())}"><strong>${esc(r.actor)}</strong><small>${r.earlier?.length?(r.earlier.length+1)+' saves (latest) · ':''}${esc(r.source||r.action)} · ${esc(stamp(r.time))}</small>${r.current?'<small>Current version</small>':''}</button>`
 const side=grouped.map(r=>button(r)+(r.earlier.length?
  `<details ${r.earlier.some((x:any)=>x.id===current.id)?'open':''}><summary>Earlier saves (${r.earlier.length})</summary>${r.earlier.map(button).join('')}</details>`:'')).join('')
 const canRestore=admin()&&!current.current&&s.term.state==='open'
 const nav=btn('Previous','prev')+btn('Next','next')+btn(allRows?'Changed rows':'All rows','toggleRows')
 const cellEdits=changes.filter((x:any)=>x.checkpoint)
 const shownChanges=cellEdits.length?cellEdits:changes
 v.insertAdjacentHTML('beforeend',`<div class="history"><div class="stack" style="align-content:start;min-width:0"><div class="spread"><h3>${esc(stamp(current.time))}</h3>${canRestore?btn('Restore this version','restore:'+current.id,'primary'):''}</div>
 <div class="row">${nav}<small>${data.sheet.rows.length-rows.length} unchanged rows hidden</small></div>
 ${grid({...data.sheet,rows},false,'',changed)}
 <details><summary>${current.earlier?.length?'Latest save edits':'Edits'} (${shownChanges.length})</summary>${table(['Student','Check','Before','After'],shownChanges.map((x:any)=>[x.name||x.person,x.checkpoint&&x.kind?kindLabel(x.kind):(x.kind||x.checkpoint),value(x.before),value(x.after)].map(esc)))}</details>
 </div><section class="card stack timeline"><input id="filterHistory" type="search" autocomplete="off" placeholder="Filter by editor or action" aria-label="Filter versions">${cursors.length?btn('Newer versions','newer'):''}${side}${data.next?btn('Older versions','older'):''}</section></div>`)
 const update=()=>pages.history(v)
 actions.newer=()=>{cursors.pop();selected='';return update()}
 actions.older=()=>{cursors.push(data.next);selected='';return update()}
 const inspect=async(cell:HTMLElement,cursor='')=>{
 const person=rows[Number(cell.closest('tr')!.dataset.row)].id
 const {entries,next}=await api(base+'/cell?'+new URLSearchParams({person,cursor,checkpoint:cell.dataset.cell!}))
 show('Cell history',entries.length?table(['When','Editor','Source','Before','After','Reason'],entries.map((item:any)=>[stamp(item.time),item.actor,item.source,value(item.before),value(item.after),item.reason].map(esc)))+(next?btn('Older edits','olderCell'):''):'<p>No recorded changes.</p>',true)
 actions.olderCell=()=>inspect(cell,next)
 }
 v.querySelectorAll<HTMLElement>('td[data-cell]').forEach(td=>{
 td.tabIndex=0;td.title='View cell history'
 td.onclick=()=>inspect(td).catch(e=>notify(e.message))
 td.onkeydown=e=>{if(e.key==='Enter')td.click()}
 })
 el<HTMLInputElement>('#filterHistory').oninput=e=>{
  const query=(e.target as HTMLInputElement).value.toLowerCase()
  v.querySelectorAll<HTMLElement>('.version').forEach(b=>b.hidden=!b.dataset.search!.includes(query))
  v.querySelectorAll<HTMLDetailsElement>('.timeline details').forEach(d=>{
   d.hidden=!d.querySelector('button:not([hidden])')
   d.open=!!query||!!d.querySelector('.selected')
  })
 }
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
 form('Review restoration','<p>'+esc(result.count)+' checks to restore · '+esc(result.skipped)+' skipped · Estimated change '+money(result.delta)+'</p><p>Restoring creates a new revision. Receipts are preserved.</p>'+(result.flags||[]).map((message:string)=>'<p>'+esc(message)+'</p>').join('')+
  table(['Student','Check','Restore to'],(result.affected||[]).map((a:any)=>[
    studentLabel(data.sheet.rows.find((p:any)=>p.id===a.person)||{name:a.person}),
    data.sheet.days.flatMap((d:any)=>d.checkpoints).find((c:any)=>c.id===a.checkpoint)?.kind||a.checkpoint,a.value].map(esc)))+
  field('reason','Reason for restoring'),'Restore',async d=>{
 await api(path+'confirm',{token:result.token,reason:d.reason});selected='';await saved('Version restored')
 })
 }
}