import {actions,api,btn,check,el,empty,esc,field,form,modal,money,notify,options,select,show,title,warn,studentLabel} from './ui'
import {state as s,admin,can,pages,refresh,visible,saved} from './state'
import {tabs} from './roster'
import {kindLabel} from './events'

export function grid(data:any,edit=false,only='',changed=new Set<string>()){
 const days=data.days.map((d:any)=>({...d,checks:d.checkpoints.filter((c:any)=>!only||c.id===only)})).filter((d:any)=>d.checks.length)
 const heads=['<th rowspan="4" class="pin">Student name</th>','','','']
 for(const d of days){
 const time=d.checks.filter((c:any)=>c.kind!=='UNIFORM')
 if(time.length){
 heads[0]+=`<th colspan="${time.length}">${esc(d.date)}</th>`
 heads[1]+=`<th colspan="${time.length}">${esc(d.title)}</th>`
 for(const part of ['AM','PM']){
 const list=time.filter((c:any)=>c.kind.startsWith(part))
 if(list.length)heads[2]+=`<th colspan="${list.length}">${part}</th>`
 for(const c of list)heads[3]+=head(c,c.kind.split('_')[1])
 }
 }
 for(const c of d.checks.filter((c:any)=>c.kind==='UNIFORM'))heads[0]+=head(c,'Uniform',4)
 }
 function head(c:any,label:string,span=1){
 const cells=data.rows.map((p:any)=>p.cells[c.id]).filter(Boolean)
 const count=cells.filter((x:any)=>x.value==='checked').length
 return `<th rowspan="${span}">${esc(label)}<br><small data-count="${esc(c.id)}">${count}/${cells.length}</small></th>`
 }
 heads[0]+='<th rowspan="4" class="money">Fines</th>'
 let total=0
 const rows=data.rows.map((p:any,i:number)=>{
 total+=p.fines||0
 return `<tr data-row="${i}"><td class="pin">${esc(studentLabel(p))}</td>`+days.map((d:any)=>d.checks.map((c:any)=>{
 const cell=p.cells[c.id]
 if(!cell)return '<td>—</td>'
 const editable=edit&&['open','reopened'].includes(d.state)
 const label=esc([studentLabel(p),d.title,kindLabel(c.kind)].join(', '))
 return `<td data-cell="${esc(c.id)}" class="${changed.has(p.id+':'+c.id)?'changed':''}"><input type="checkbox" aria-label="${label}" title="${label}" ${cell.value==='checked'?'checked':''} ${editable?'':'disabled'} ${cell.value==='excused'?'hidden':''}>${cell.value==='excused'?(editable?btn('Excused','excused','plain'):'Excused'):''}</td>`
 }).join('')).join('')+'<td class="money">'+money(p.fines)+'</td></tr>'
 }).join('')
 const span=days.reduce((n:number,d:any)=>n+d.checks.length,1)
 return '<div class="sheet"><table class="grid"><thead>'+heads.map(h=>'<tr>'+h+'</tr>').join('')+'</thead><tbody>'+rows+'</tbody><tfoot><tr><td colspan="'+span+'">Group total</td><td class="money">'+money(total)+'</td></tr></tfoot></table></div>'
}
let pending=0,live=0
pages.sheet=async v=>{
 const bar=tabs(),path='/terms/'+s.term.id+'/groups/'+s.group+'/sheet'
 const data=await api(path)
 if(!v.isConnected)return
 let focus='',query='',missing=false
 const editable=can('check')&&s.term.state==='open'
 const open=data.days.filter((d:any)=>['open','reopened'].includes(d.state))
 const allChecks=data.days.flatMap((d:any)=>d.checkpoints.map((c:any)=>[c.id,d.title+' · '+d.date+' · '+kindLabel(c.kind)]))
 const tick=++live
 v.innerHTML=title('Attendance',data.rows.length+' students · '+data.days.length+(data.days.length===1?' event day':' event days'),
 (admin()?btn('＋ Event','day'):'')+(can('roster')?btn('Manage roster','page:roster'):'')+(can('import')&&open.length?btn('Import CSV','chooseCsv','primary'):''))+bar+
 '<div class="toolbar"><input class="grow" type="search" id="query" placeholder="Search by name or ID" aria-label="Search roster"><select id="focus" aria-label="Checkpoint">'+options([['','All checkpoints'],...allChecks])+'</select>'+check('missing','Unchecked only')+(editable?btn('Edit range','range')+btn('Undo last edit','undoLast','','id="undoLast" hidden'):'')+'</div><div id="matrix"></div><small>Counts show checked / eligible. Fines update after finalization. '+(editable?'Long-press, right-click or press Shift + F10 to excuse a student.':'Read-only sheet.')+'</small>'
 const matrix=el('#matrix')
 function filter(){
 matrix.querySelectorAll('tbody tr').forEach((tr:any,i)=>{
 const p=data.rows[i]
 tr.hidden=!String(p.name+' '+p.number).toLowerCase().includes(query)||missing&&!Array.from(tr.querySelectorAll('[data-cell]')).some((td:any)=>p.cells[td.dataset.cell]?.value==='unchecked')
 })
 }
 function draw(){
 const old=el('.sheet',matrix),active=document.activeElement as HTMLElement
 const idx=active?.closest('tr')?.dataset.row,c=active?.closest('td')?.dataset.cell
 matrix.innerHTML=grid(data,editable,focus);filter()
 const box=el('.sheet',matrix)
 if(old){box.scrollTop=old.scrollTop;box.scrollLeft=old.scrollLeft}
 if(c)el(`[data-row="${idx}"] [data-cell="${CSS.escape(c)}"] input`,box)?.focus({preventScroll:true})
 }
 draw()
 el<HTMLSelectElement>('#focus').onchange=e=>{focus=(e.target as HTMLSelectElement).value;draw()}
 el<HTMLInputElement>('#query').oninput=e=>{query=(e.target as HTMLInputElement).value.toLowerCase().trim();filter()}
 el<HTMLInputElement>('[name=missing]').onchange=e=>{missing=(e.target as HTMLInputElement).checked;filter()}
 function locate(target:HTMLElement){
 const td=target.closest('td'),checkpoint=td?.dataset.cell,person=data.rows[Number(td?.closest('tr')?.dataset.row)]
 const day=data.days.find((d:any)=>d.checkpoints.some((c:any)=>c.id===checkpoint))
 if(!day||!checkpoint||!person?.cells[checkpoint])return
 return {day,person,checkpoint,cell:person.cells[checkpoint]}
 }
 const busy=new Set<string>()
 function merge(updates:any){
 if(!v.isConnected||updates.revision<data.revision)return
 if(updates.partial){
  for(const patch of updates.rows){
   const row=data.rows.find((p:any)=>p.id===patch.id)
   if(row)Object.assign(row.cells,patch.cells)
  }
  data.revision=updates.revision
 }else if(!updates.unchanged)Object.assign(data,updates)
 }
 async function write(day:any,checks:any[],key:string=crypto.randomUUID()){
 if(checks.some(c=>busy.has(c.person+':'+c.checkpoint)))return notify('Wait for this check to finish saving.')
 checks.forEach(c=>busy.add(c.person+':'+c.checkpoint))
 pending++
 const sync=el('#sync')
 sync.textContent='Saving…'
 try{
 const result=await api('/days/'+day.id+'/checks',{checks},'POST',key)
 if(result.revisionId)s.undo=result.revisionId
 const updated=await api(path+'?since='+data.revision)
 if(!v.isConnected)return
 merge(updated)
 if(pending===1){draw();sync.textContent='Saved'}
 const undo=el<HTMLButtonElement>('#undoLast',v)
 if(undo)undo.hidden=!s.undo
 }catch(e:any){
 sync.textContent='Review required'
 if(v.isConnected)draw()
 if(!v.isConnected)return
 if(e.status===409){show('This sheet changed','<p>Another edit was saved. Reload the latest values before checking again.</p>'+btn('Reload','refresh'));return}
 actions.retrySave=()=>{modal.close();return write(day,checks,key)}
 show('Save not confirmed','<p>'+esc(e.message)+'</p>'+btn('Retry','retrySave'))
 }finally{pending--;checks.forEach(c=>busy.delete(c.person+':'+c.checkpoint))}
 }
 matrix.onchange=e=>{
 const input=e.target as HTMLInputElement,loc=locate(input)
 if(!loc)return
 const {day,person,checkpoint,cell}=loc
 input.disabled=true
 void write(day,[{person:person.id,checkpoint,version:cell.version,value:input.checked?'checked':'unchecked'}])
 }
 function exception(target:HTMLElement){
 const loc=locate(target)
 if(!loc||!editable||!['open','reopened'].includes(loc.day.state))return
 const {day,person,checkpoint,cell}=loc
 const excused=cell.value==='excused'
 form(excused?'Remove excuse':'Excuse attendance','<p>'+esc(studentLabel(person))+' · '+esc(day.title)+'</p>'+field('reason','Reason'),excused?'Set unchecked':'Excuse',v=>{
 modal.close()
 return write(day,[{person:person.id,checkpoint,version:cell.version,value:excused?'unchecked':'excused',reason:v.reason}])
 })
 }
 actions.excused=(_,b)=>exception(b)
 matrix.oncontextmenu=e=>{if(editable){e.preventDefault();exception(e.target as HTMLElement)}}
 let press:number
 matrix.onpointerdown=e=>{
 if(e.pointerType==='touch')press=window.setTimeout(()=>exception(e.target as HTMLElement),650)
 }
 matrix.onpointerup=matrix.onpointercancel=matrix.onpointermove=()=>clearTimeout(press)
 matrix.onkeydown=e=>{
 const input=e.target as HTMLInputElement
 if(e.key==='F10'&&e.shiftKey){e.preventDefault();exception(input);return}
 if(!e.key.startsWith('Arrow'))return
 e.preventDefault()
 const direction=['ArrowUp','ArrowLeft'].includes(e.key)?-1:1
 const inline=['ArrowLeft','ArrowRight'].includes(e.key)
 const tr=input.closest('tr')!,col=input.closest('td')!.cellIndex
 const els=Array.from(matrix.querySelectorAll<HTMLInputElement>('tbody tr:not([hidden]) input:not(:disabled):not([hidden])')).filter(x=>inline?x.closest('tr')===tr:x.closest('td')!.cellIndex===col)
 els[els.indexOf(input)+direction]?.focus()
 }
 actions.undoLast=()=>form('Undo most recent edit','<p>Only checks that have not changed since your edit will be reversed.</p>'+field('reason','Reason'),'Undo',async d=>{
 await api('/history/'+s.undo+'/undo',{reason:d.reason,term:s.term.id,group:s.group})
 s.undo=null
 await saved('Edit reversed')
 })
 actions.chooseCsv=()=>form('Import CSV',select('day','Open event',open.map((d:any)=>[d.id,d.title+' · '+d.date])),'Continue',d=>actions.csv(d.day,v))
 actions.range=()=>{
 const d=open.find((day:any)=>day.checkpoints.some((c:any)=>c.id===focus))
 if(!d)return notify('Choose a single open checkpoint first.')
 const list=data.rows.filter((p:any)=>p.cells[focus]&&p.cells[focus].value!=='excused')
 if(!list.length)return notify('No eligible students')
 const choices=list.map((p:any)=>[p.id,studentLabel(p)])
 form('Check a range',select('start','From',choices)+select('end','Through',choices),'Preview',x=>{
 const lo=list.findIndex((p:any)=>p.id===x.start),hi=list.findIndex((p:any)=>p.id===x.end)
 const range=list.slice(Math.min(lo,hi),Math.max(lo,hi)+1).filter((p:any)=>p.cells[focus].value==='unchecked')
 if(!range.length)throw Error('No unchecked students in this range.')
 form('Confirm '+range.length+' checks',range.map((p:any)=>esc(studentLabel(p))).join(', '),'Confirm checks',()=>{
 modal.close();return write(d,range.map((p:any)=>({person:p.id,checkpoint:focus,value:'checked',version:p.cells[focus].version})))
 })
 })
 }
 const poll=async()=>{
 if(!v.isConnected||live!==tick){clearInterval(interval);return}
 if(document.hidden||pending||modal.open)return
 try{
 const updates=await api(path+'?since='+data.revision)
 if(!pending&&v.isConnected&&updates.rows&&updates.revision!==data.revision){merge(updates);draw()}
 }catch{if(v.isConnected)el('#sync').textContent='Sync interrupted'}
 }
 const interval=setInterval(poll,15000)
 window.onfocus=poll
}