import {actions,api,btn,cache,check,el,empty,esc,field,form,modal,money,notify,options,select,show,title,warn,studentLabel} from './ui'
import {state as s,admin,can,pages,refresh,visible,saved} from './state'
import {tabs} from './roster'
import {kindLabel} from './events'

export function eventHeaders(days:any[]){
 const heads:[string,string,string,string]=['','','','']
 const orderedDays=days.map((d:any)=>{
  const raw=d.checks||d.checkpoints||[]
  const time=raw.filter((c:any)=>c.kind!=='UNIFORM')
  const uniform=raw.filter((c:any)=>c.kind==='UNIFORM')
  const ordered:any[]=[]
  if(time.length){
   heads[0]+=`<th colspan="${time.length}">${esc(d.date)}</th>`
   heads[1]+=`<th colspan="${time.length}">${esc(d.title)}</th>`
   for(const part of ['AM','PM']){
    const list=time.filter((c:any)=>c.kind.startsWith(part))
    if(list.length)heads[2]+=`<th colspan="${list.length}">${part}</th>`
    for(const c of list){heads[3]+=`<th>${esc(c.kind.split('_')[1])}</th>`;ordered.push(c)}
   }
   for(const c of time)if(!c.kind.startsWith('AM')&&!c.kind.startsWith('PM'))ordered.push(c)
  }
  for(const c of uniform){heads[0]+='<th rowspan="4">Uniform</th>';ordered.push(c)}
  return {...d,checks:ordered}
 })
 return {heads,orderedDays}
}
export function grid(data:any,edit=false,only='',changed=new Set<string>(),payments=false,showTotal=true){
 const days=data.days.filter((d:any)=>!only||d.id===only).map((d:any)=>({...d,checks:d.checkpoints})).filter((d:any)=>d.checks.length)
 const {heads:evHeads,orderedDays}=eventHeaders(days)
 const heads=[
  '<th rowspan="4" class="pin">Student name</th>'+evHeads[0]+'<th rowspan="4" class="money">Fines</th>'+(payments?'<th rowspan="4" class="money">Paid</th><th rowspan="4" class="money">Balance</th>':''),
  evHeads[1],
  evHeads[2],
  evHeads[3]
 ]
 let total=0,paidTotal=0,dueTotal=0
 const rows=data.rows.map((p:any,i:number)=>{
 total+=p.fines||0
 if(payments){paidTotal+=p.paid||0;dueTotal+=p.due||0}
 return `<tr data-row="${i}"><td class="pin">${esc(studentLabel(p))}</td>`+orderedDays.map((d:any)=>d.checks.map((c:any)=>{
 const cell=p.cells[c.id]
 if(!cell)return '<td>—</td>'
 const editable=edit&&['open','reopened'].includes(d.state)
 const label=esc([studentLabel(p),d.title,kindLabel(c.kind)].join(', '))
 return `<td data-cell="${esc(c.id)}" tabindex="-1" class="${changed.has(p.id+':'+c.id)?'changed':''}"><input type="checkbox" aria-label="${label}" title="${label}" ${cell.value==='checked'?'checked':''} ${editable?'':'disabled'} ${cell.value==='excused'?'hidden':''}>${cell.value==='excused'?(editable?btn('Excused','excused','plain'):'Excused'):''}</td>`
 }).join('')).join('')+'<td class="money">'+money(p.fines)+'</td>'+(payments?'<td class="money">'+money(p.paid)+'</td><td class="money">'+money(p.due)+'</td>':'')+'</tr>'
 }).join('')
 const span=orderedDays.reduce((n:number,d:any)=>n+d.checks.length,1)
 const foot=showTotal?'<tfoot><tr><td colspan="'+span+'">Group total</td><td class="money">'+money(total)+'</td>'+(payments?'<td class="money">'+money(paidTotal)+'</td><td class="money">'+money(dueTotal)+'</td>':'')+'</tr></tfoot>':''
 return '<div class="sheet"><table class="grid"><thead>'+heads.map(h=>'<tr>'+h+'</tr>').join('')+'</thead><tbody>'+rows+'</tbody>'+foot+'</table></div>'
}
type Pending={count:number,retry?:()=>void}
const pending=new Set<Pending>()
export function hasPending(){return pending.size>0}
export function renderPending(idle=''){
 const sync=el('#sync')
 if(!sync)return
 const count=Array.from(pending).reduce((n,p)=>n+p.count,0)
 sync.textContent=count?count+' pending':idle
 if(Array.from(pending).some(p=>p.retry))sync.insertAdjacentHTML('beforeend',btn('Retry','retryChecks'))
}
actions.retryChecks=()=>{for(const p of pending)p.retry?.()}
window.addEventListener('beforeunload',e=>{
 if(hasPending()){e.preventDefault();e.returnValue=true}
})

let live=0
pages.sheet=async v=>{
 const bar=tabs(),path='/terms/'+s.term.id+'/groups/'+s.group+'/sheet'
 let fromCache=cache.has(path)
 const data=fromCache?cache.get(path):await api(path)
 if(!fromCache)cache.set(path,data)
 if(!v.isConnected)return
 let focus='',query='',missing=false
 const editable=can('check')&&s.term.state==='open'
 const open=data.days.filter((d:any)=>['open','reopened'].includes(d.state))
 const tick=++live
 v.innerHTML=`<div class="page-head"><div class="title-inline"><h1>Attendance</h1><small>${data.rows.length} students · ${data.days.length}${data.days.length===1?' event day':' event days'}</small></div><div class="row">${(admin()?btn('＋ Event','day'):'')+(can('roster')?btn('Manage roster','page:roster'):'')+(can('import')&&open.length?btn('Import CSV','chooseCsv','primary'):'')}</div></div>`+bar+
 '<div class="toolbar"><input class="grow" type="search" id="query" autocomplete="off" placeholder="Search by name or ID" aria-label="Search roster"><select id="focus" aria-label="Event">'+options([['','All events'],...data.days.map((d:any)=>[d.id,d.title+' · '+d.date])])+'</select>'+check('missing','Unchecked only')+(editable?btn('Edit range','range')+btn('Undo last edit','undoLast','','id="undoLast" hidden'):'')+'</div><div id="matrix"></div><small>Fines update after finalization. '+(editable?'Click a cell to select, press Space to check/uncheck. Right-click to excuse.':'Read-only sheet.')+'</small>'
 const matrix=el('#matrix')
 let rowById=new Map<string,any>(),dayByCheckpoint=new Map<string,any>()
 let visibleCheckIds:string[]=[],rowEls:HTMLTableRowElement[]=[]
 let activeTd:HTMLElement|null=null,activeTr:HTMLTableRowElement|null=null
 function indexData(){
  rowById=new Map()
  for(const row of data.rows){row._q=(row.name+' '+row.number).toLowerCase();rowById.set(row.id,row)}
  dayByCheckpoint=new Map()
  for(const day of data.days)for(const cp of day.checkpoints)dayByCheckpoint.set(cp.id,day)
 }
 indexData()
 let selectedRow:string|undefined,selectedCell:string|undefined
 function selectCell(td:HTMLElement|null,focusTarget=true){
  activeTd?.classList.remove('selected')
  activeTr?.classList.remove('selected-row')
  activeTd=null;activeTr=null
  const tr=td?.closest<HTMLTableRowElement>('tbody tr')
  if(!tr||!td){selectedRow=undefined;selectedCell=undefined;return}
  tr.classList.add('selected-row')
  activeTr=tr
  selectedRow=tr.dataset.row
  if(td.dataset.cell){
   td.classList.add('selected')
   activeTd=td
   selectedCell=td.dataset.cell
   if(focusTarget){
    const input=td.querySelector<HTMLInputElement>('input[type=checkbox]:not(:disabled):not([hidden])')
    if(input)input.focus({preventScroll:true})
    else td.focus({preventScroll:true})
   }
  }else{
   selectedCell=undefined
   if(focusTarget)td.focus?.({preventScroll:true})
  }
 }
 function filter(){
  for(let i=0;i<rowEls.length;i++){
   const p=data.rows[i]
   rowEls[i].hidden=!p._q.includes(query)||missing&&!visibleCheckIds.some(cid=>p.cells[cid]?.value==='unchecked')
  }
 }
 function draw(){
  const old=el('.sheet',matrix),active=document.activeElement as HTMLElement|null
  const hadFocus=!!active&&matrix.contains(active)
  const idx=active?.closest('tr')?.dataset.row??selectedRow,c=active?.closest('td')?.dataset.cell??selectedCell
  visibleCheckIds=data.days.filter((d:any)=>!focus||d.id===focus).flatMap((d:any)=>d.checkpoints.map((cp:any)=>cp.id))
  matrix.innerHTML=grid(data,editable,focus)
  activeTd=null;activeTr=null
  const box=el('.sheet',matrix)
  rowEls=Array.from(box.querySelectorAll<HTMLTableRowElement>('tbody tr'))
  filter()
  if(old){box.scrollTop=old.scrollTop;box.scrollLeft=old.scrollLeft}
  if(idx!==undefined){
   const tr=box.querySelector<HTMLTableRowElement>(`tbody tr[data-row="${CSS.escape(idx)}"]`)
   if(tr){
    tr.classList.add('selected-row')
    activeTr=tr
    if(c){
     const td=tr.querySelector<HTMLElement>(`td[data-cell="${CSS.escape(c)}"]`)
     if(td){
      td.classList.add('selected')
      activeTd=td
      if(hadFocus){
       const input=td.querySelector<HTMLInputElement>('input[type=checkbox]:not(:disabled):not([hidden])')
       if(input)input.focus({preventScroll:true})
       else td.focus({preventScroll:true})
      }
     }
    }
   }
  }
 }
 draw()
 el<HTMLSelectElement>('#focus').onchange=e=>{focus=(e.target as HTMLSelectElement).value;draw()}
 el<HTMLInputElement>('#query').oninput=e=>{query=(e.target as HTMLInputElement).value.toLowerCase().trim();filter()}
 el<HTMLInputElement>('[name=missing]').onchange=e=>{missing=(e.target as HTMLInputElement).checked;filter()}
 function locate(target:HTMLElement){
 const td=target.closest('td'),checkpoint=td?.dataset.cell,person=data.rows[Number(td?.closest('tr')?.dataset.row)]
 const day=checkpoint?dayByCheckpoint.get(checkpoint):undefined
 if(!day||!checkpoint||!person?.cells[checkpoint])return
 return {day,person,checkpoint,cell:person.cells[checkpoint]}
 }
 type Queued={day:any,person:string,checkpoint:string,value:string,reason?:string}
 const confirmed=new Map<string,{value:string,version:number}>()
 const queued=new Map<string,Queued>()
 let flushing=false,needsDraw=false
 function merge(updates:any){
  if(!v.isConnected||updates.revision<data.revision)return
  if(updates.partial){
   for(const patch of updates.rows){
    const row=rowById.get(patch.id)
    if(row)Object.assign(row.cells,patch.cells)
   }
   data.revision=updates.revision
  }else if(!updates.unchanged){Object.assign(data,updates);indexData()}
  cache.set(path,data)
 }
 function syncConfirmed(){
  for(const row of data.rows)
   for(const [cid,cell] of Object.entries<any>(row.cells))
    if(!queued.has(row.id+':'+cid))confirmed.set(row.id+':'+cid,{value:cell.value,version:cell.version})
 }
 syncConfirmed()
 function hasRemoteDiff(updates:any){
  if(updates.unchanged)return false
  if(!updates.partial)return true
  return (updates.rows||[]).some((patch:any)=>Object.entries<any>(patch.cells).some(([cid,c])=>{
   const prev=confirmed.get(patch.id+':'+cid)
   return !prev||prev.value!==c.value||prev.version!==c.version
  }))
 }
 const status:Pending={count:0}
 let sending=0
 function progress(idle=''){
  status.count=sending+queued.size
  if(status.count)pending.add(status)
  else pending.delete(status)
  renderPending(idle)
 }
 async function save(day:string,checks:unknown[]){
  const key=crypto.randomUUID()
  for(let attempt=0;;attempt++){
   try{
    const result=await api('/days/'+day+'/checks',{checks},'POST',key)
    if(!result)throw new Error('Missing save confirmation')
    return result
   }catch(e:any){
    if(e.status&&e.status<500&&![408,429].includes(e.status))throw e
    if(attempt===0)await new Promise(resolve=>setTimeout(resolve,500))
    else await new Promise<void>(resolve=>{
     status.retry=()=>{delete status.retry;renderPending();resolve()}
     renderPending()
    })
   }
  }
 }
 function enqueue(day:any,items:Omit<Queued,'day'>[],redraw=false){
  for(const item of items){
   const row=rowById.get(item.person)
   if(row?.cells[item.checkpoint]){
    row.cells[item.checkpoint].value=item.value
    if(item.value==='excused')row.cells[item.checkpoint].reason=item.reason
    else delete row.cells[item.checkpoint].reason
   }
   queued.set(item.person+':'+item.checkpoint,{day,...item})
  }
  if(redraw){needsDraw=true;draw()}
  else if(missing)filter()
  progress()
  void flush()
 }
 async function flush(){
  if(flushing)return
  flushing=true
  const rejected:string[]=[]
  try{
   while(queued.size>0){
    const first=queued.values().next().value!
    const day=first.day
    const batch:Queued[]=[]
    for(const [k,item] of Array.from(queued.entries())){
     if(item.day.id===day.id){batch.push(item);queued.delete(k)}
    }
    const checks=batch.filter(item=>{
     const prev=confirmed.get(item.person+':'+item.checkpoint)
     return item.value==='excused'||item.value!==prev?.value
    }).map(item=>({
     person:item.person,checkpoint:item.checkpoint,value:item.value,
     ...(item.reason!==undefined?{reason:item.reason}:{}),
     version:confirmed.get(item.person+':'+item.checkpoint)?.version??0
    }))
    if(!checks.length)continue
    sending=checks.length
    progress()
    let result
    try{result=await save(day.id,checks)}
    catch(e:any){
     const names=checks.map(c=>{
      const person=rowById.get(c.person)
      const point=day.checkpoints.find((p:any)=>p.id===c.checkpoint)
      return esc(studentLabel(person)+' · '+kindLabel(point.kind))
     })
     rejected.push('<p>'+esc(day.title)+' · '+esc(day.date)+' — '+esc(e.message)+'</p>'+names.join('<br>'))
     continue
    }finally{sending=0}
    if(result.revisionId){
     s.undo=result.revisionId
     if(v.isConnected){const undo=el<HTMLButtonElement>('#undoLast',v);if(undo)undo.hidden=false}
    }
    const sent=new Map(checks.map(c=>[c.person+':'+c.checkpoint,c]))
    for(const {person,checkpoint,version} of result.versions||[]){
     const k=person+':'+checkpoint,item=sent.get(k)
     if(item)confirmed.set(k,{value:item.value,version})
     const row=rowById.get(person)
     if(row?.cells[checkpoint])row.cells[checkpoint].version=version
    }
   }
   progress(rejected.length?'Review required':'Saved')
   if(v.isConnected&&queued.size===0){
    try{
     const updated=await api(rejected.length?path:path+'?since='+data.revision)
     if(v.isConnected&&queued.size===0){
      const remoteChanged=hasRemoteDiff(updated)
      merge(updated)
      syncConfirmed()
      if(needsDraw||remoteChanged)draw()
      needsDraw=false
     }
    }catch{}
   }
   if(rejected.length)show('Checks not saved',rejected.join('')+btn('Reload','refresh'))
  }finally{
   flushing=false
   if(queued.size>0)void flush()
  }
 }
 matrix.onchange=e=>{
 const input=e.target as HTMLInputElement,loc=locate(input)
 if(!loc)return
 const {day,person,checkpoint}=loc
 enqueue(day,[{person:person.id,checkpoint,value:input.checked?'checked':'unchecked'}])
 }
 function exception(target:HTMLElement){
 const loc=locate(target)
 if(!loc||!editable||!['open','reopened'].includes(loc.day.state))return
 const {day,person,checkpoint,cell}=loc
 const excused=cell.value==='excused'
 form(excused?'Remove excuse':'Excuse attendance','<p>'+esc(studentLabel(person))+' · '+esc(day.title)+'</p>'+field('reason','Reason'),excused?'Set unchecked':'Excuse',v=>{
 modal.close()
 enqueue(day,[{person:person.id,checkpoint,value:excused?'unchecked':'excused',reason:v.reason}],true)
 })
 }
 actions.excused=(_,b)=>exception(b)
 matrix.addEventListener('focusin',e=>{
  const td=(e.target as HTMLElement).closest<HTMLElement>('tbody td')
  if(td)selectCell(td,false)
 })
 matrix.onclick=e=>{
  const target=e.target as HTMLElement
  const td=target.closest<HTMLElement>('tbody td')
  if(!td)return
  if(target.matches('input[type=checkbox],button')){selectCell(td,false);return}
  selectCell(td,true)
 }
 matrix.oncontextmenu=e=>{
  if(!editable||e.button!==2)return
  const td=(e.target as HTMLElement).closest<HTMLElement>('td[data-cell]')
  if(!td)return
  e.preventDefault()
  selectCell(td,false)
  exception(td)
 }
 matrix.onkeydown=e=>{
  const target=e.target as HTMLElement
  const td=target.closest<HTMLTableCellElement>('td[data-cell]')
  if(e.key===' '){
   if(target instanceof HTMLInputElement)return
   if(!td)return
   e.preventDefault()
   const input=td.querySelector<HTMLInputElement>('input[type=checkbox]:not(:disabled):not([hidden])')
   if(!input)return
   const loc=locate(td)
   if(!loc)return
   input.checked=!input.checked
   enqueue(loc.day,[{person:loc.person.id,checkpoint:loc.checkpoint,value:input.checked?'checked':'unchecked'}])
   return
  }
  if(!e.key.startsWith('Arrow')||!td)return
  e.preventDefault()
  let next:HTMLElement|null=null
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
   let cur:Element|null=e.key==='ArrowLeft'?td.previousElementSibling:td.nextElementSibling
   while(cur){
    if(cur instanceof HTMLTableCellElement&&cur.dataset.cell!==undefined){next=cur;break}
    cur=e.key==='ArrowLeft'?cur.previousElementSibling:cur.nextElementSibling
   }
  }else{
   const col=td.cellIndex
   const up=e.key==='ArrowUp'
   let tr:Element|null=up?td.parentElement?.previousElementSibling||null:td.parentElement?.nextElementSibling||null
   while(tr){
    if(tr instanceof HTMLTableRowElement&&!tr.hidden){
     const cell=tr.cells[col]
     if(cell&&cell.dataset.cell!==undefined){next=cell;break}
    }
    tr=up?tr.previousElementSibling:tr.nextElementSibling
   }
  }
  if(next)selectCell(next,true)
 }
 actions.undoLast=()=>form('Undo most recent edit','<p>Only checks that have not changed since your edit will be reversed.</p>'+field('reason','Reason'),'Undo',async d=>{
 await api('/history/'+s.undo+'/undo',{reason:d.reason,term:s.term.id,group:s.group})
 s.undo=null
 await saved('Edit reversed')
 })
 actions.chooseCsv=()=>form('Import CSV',select('day','Open event',open.map((d:any)=>[d.id,d.title+' · '+d.date])),'Continue',d=>actions.csv(d.day,v))
 actions.range=()=>{
 const candidateDays=focus?open.filter((day:any)=>day.id===focus):open
 const openChecks=candidateDays.flatMap((d:any)=>d.checkpoints.map((c:any)=>[d.id+':'+c.id,(focus?'':d.title+' · ')+kindLabel(c.kind)]))
 if(!openChecks.length)return notify('No open events available.')
 if(!data.rows.length)return notify('No eligible students')
 const choices=data.rows.map((p:any)=>[p.id,studentLabel(p)])
 form('Check a range',select('target','Checkpoint',openChecks)+select('start','From',choices)+select('end','Through',choices),'Preview',x=>{
 const [dayId,checkId]=x.target.split(':')
 const d=open.find((day:any)=>day.id===dayId)
 const list=data.rows.filter((p:any)=>p.cells[checkId]&&p.cells[checkId].value!=='excused')
 const lo=list.findIndex((p:any)=>p.id===x.start),hi=list.findIndex((p:any)=>p.id===x.end)
 if(lo<0||hi<0)throw Error('Choose eligible students for this checkpoint.')
 const range=list.slice(Math.min(lo,hi),Math.max(lo,hi)+1).filter((p:any)=>p.cells[checkId].value==='unchecked')
 if(!range.length)throw Error('No unchecked students in this range.')
 form('Confirm '+range.length+' checks',range.map((p:any)=>esc(studentLabel(p))).join(', '),'Confirm checks',()=>{
 modal.close();enqueue(d,range.map((p:any)=>({person:p.id,checkpoint:checkId,value:'checked'})),true)
 })
 })
 }
 const poll=async()=>{
 if(!v.isConnected||live!==tick){clearInterval(interval);return}
 if(document.hidden||flushing||queued.size>0||modal.open)return
 try{
 const updates=await api(path+'?since='+data.revision)
 if(!flushing&&queued.size===0&&v.isConnected&&updates.rows&&updates.revision!==data.revision){merge(updates);syncConfirmed();draw()}
 }catch{if(v.isConnected)renderPending('Sync interrupted')}
 }
 const interval=setInterval(poll,15000)
 window.onfocus=poll
 if(fromCache)void poll()
}
