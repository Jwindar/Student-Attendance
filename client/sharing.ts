import {actions,api,app,bind,brand,btn,check,el,esc,field,form,modal,money,notify,select,shell,show,submit,title} from './ui'
import {state as s,groups,pages,refresh,saved} from './state'
import {grid} from './sheet'
import {kindLabel} from './events'
const path=()=>'/terms/'+s.term.id+'/shares'
const label=(mode:string)=>mode==='lookup'?'Individual lookup':'Whole sheet'
function parseHeaders(headers:string[]){
 const days:any[]=[]
 const byDay=new Map<string,any>()
 headers.forEach((h,i)=>{
  const first=h.indexOf(' · '),last=h.lastIndexOf(' · ')
  const date=first>0?h.slice(0,first):''
  const dayTitle=first>0&&last>first?h.slice(first+3,last):h
  const kind=last>=0?h.slice(last+3):'FLAT'
  const key=date+'|'+dayTitle
  let day=byDay.get(key)
  if(!day){day={date,title:dayTitle,state:'finalized',checkpoints:[]};byDay.set(key,day);days.push(day)}
  day.checkpoints.push({id:String(i),kind})
 })
 return days
}
function firstGroup(rows:any[]){
 return groups.find(([g])=>rows.some((r:any)=>String(r.group)===g))?.[0]||'1'
}
function publicGrid(result:any,group?:string){
 const filtered=group?result.rows.filter((p:any)=>String(p.group)===group):result.rows
 if(!filtered.length)return '<div class="empty card"><h2>No students in this group</h2><p>Select another group tab above.</p></div>'
 const payments=result.rows.some((p:any)=>p.paid!==undefined)
 const days=parseHeaders(result.headers||[])
 const used=new Set<string>()
 const rows=filtered.map((p:any,idx:number)=>{
  const cells:Record<string,{value:string,version:number}>={}
  ;(p.checks||[]).forEach((v:string,i:number)=>{
   if(v!=='—'){cells[String(i)]={value:v,version:1};used.add(String(i))}
  })
  return {id:String(idx),name:p.name,fines:p.fines,paid:p.paid,due:p.due,cells}
 })
 const visibleDays=days.map((d:any)=>({...d,checkpoints:d.checkpoints.filter((c:any)=>used.has(c.id))})).filter((d:any)=>d.checkpoints.length)
 return grid({days:visibleDays,rows},false,'',new Set(),payments,false)
}
function absenceSummary(result:any){
 const row=result.rows?.[0]
 if(!row)return ''
 const list:any[]=result.absences||[]
 const payments=row.paid!==undefined
 const stats=`<div class="row"><div class="stat"><small>Total fines</small><strong>${money(row.fines)}</strong></div>${payments?`<div class="stat"><small>Paid</small><strong>${money(row.paid)}</strong></div><div class="stat"><small>Balance</small><strong>${money(row.due)}</strong></div>`:''}</div>`
 const items=list.length?`<ul class="absences">${list.map(a=>`<li><div><strong>${esc(a.title)}</strong><small>${esc(a.date)}${a.missed?.length?' · Missed: '+esc(a.missed.map(kindLabel).join(', ')):''}</small></div><strong class="money">${money(a.fee)}</strong></li>`).join('')}</ul><div class="spread absence-total"><strong>Total fines</strong><strong class="money">${money(row.fines)}</strong></div>`:''
 return `<section class="card stack" id="absenceSummary"><div class="spread"><div><h2>Absences</h2><p>${list.length?list.length+(list.length===1?' event with missed checks':' events with missed checks'):'No absences recorded.'}</p></div>${stats}</div>${items}</section>`
}
function projection(result:any,group?:string){
 if(result.mode==='sheet'){
  const active=group||firstGroup(result.rows)
  const tabs=`<div class="tabs" data-preview-tabs>${groups.map(([g,name])=>`<button type="button" data-g="${g}" class="${g===active?'active':''}">${esc(name)}</button>`).join('')}</div>`
  return tabs+`<div id="previewGrid">${publicGrid(result,active)}</div>`
 }
 return publicGrid(result)+absenceSummary(result)
}
function reveal(value:string,heading:string){
 show(heading,'<div class="stack"><p>Keep this link private. You can copy it again from Sharing.</p><div class="row"><input type="text" readonly id="shared" class="grow" autocomplete="off" aria-label="Share link">'+btn('Copy','copyLink','primary')+'</div></div>')
 const input=el<HTMLInputElement>('#shared')
 input.value=value
 input.onclick=()=>input.select()
 actions.copyLink=async(_,button)=>{await navigator.clipboard.writeText(value);button.textContent='Copied'}
}
async function publish(data:any,suffix=''){
 const result=await api(path()+suffix,data)
 await refresh()
 if(!result.url)throw Error('The link was already issued. Select Replace link to get a fresh one.')
 reveal(new URL(result.url,location.origin).href,'New semester link')
}
let activeShares:any[]=[]
pages.shares=async v=>{
 const {shares}=await api(path())
 activeShares=shares
 const open=s.term.state==='open'
 v.innerHTML=title('Sharing','Read-only links for '+s.term.year+' · '+s.term.semester,open?btn('＋ Create link','newShare','primary'):'')+
 '<div class="cards">'+['lookup','sheet'].map(mode=>{
 const row=shares.find((x:any)=>x.mode===mode&&x.active)
 return '<section class="card stack"><h2>'+label(mode)+'</h2><p>'+(row?'Sharing enabled · '+(row.payments?'Payments visible':'Payments hidden'):'Sharing disabled')+'</p><p>'+(mode==='sheet'?'Anyone with the link can view the entire semester.':'Each student enters their ID number and surname to view their own attendance and fines.')+'</p><div class="row">'+(row?btn('Copy link','copyShare:'+row.id)+btn('Unshare','unshare:'+row.id,'danger')+(open?btn('Replace link','rotate:'+row.id):''):'')+'</div></section>'
 }).join('')+'</div>'
}
actions.copyShare=async(id,button)=>{
 const row=activeShares.find((x:any)=>x.id===id)
 if(!row?.url)return notify('Select Replace link once to enable copying this link.')
 await navigator.clipboard.writeText(new URL(row.url,location.origin).href)
 button.textContent='Copied'
}
actions.newShare=()=>form('Create a semester link',select('mode','Who can see attendance?', [['lookup','Individual lookup'],['sheet','Anyone with the link · whole sheet']])+check('payments','Show payments and remaining balance'),'Preview fields',async d=>{
 const body={mode:d.mode,payments:!!d.payments}
 const preview=await api(path()+'/preview?mode='+body.mode+'&payments='+(body.payments?'1':'0'))
 form('Confirm sharing','<p>'+label(body.mode)+' · '+esc(s.term.year)+' · '+esc(s.term.semester)+'</p>'+
 '<p>'+(body.mode==='lookup'?'Example of an individual result':'Everyone with this link can view the following rows')+'</p>'+projection(preview)+
 '<p>Private IDs, history and staff accounts stay hidden.</p>','Enable link',()=>publish(body),true)
 const tabBar=modal.querySelector<HTMLElement>('[data-preview-tabs]')
 if(tabBar)tabBar.onclick=e=>{
  const b=(e.target as HTMLElement).closest<HTMLButtonElement>('button[data-g]')
  if(!b)return
  tabBar.querySelectorAll('button').forEach(x=>x.classList.toggle('active',x===b))
  el('#previewGrid',modal).innerHTML=publicGrid(preview,b.dataset.g)
 }
})
actions.rotate=id=>form('Replace link','<p>The current link will stop working immediately.</p>','Replace',()=>publish({},'/'+id+'/rotate'))
actions.unshare=id=>form('Disable sharing','<p>All visitors using this link will lose access.</p>','Unshare',async()=>{
 await api(path()+'/'+id+'/revoke',{});await saved('Link disabled')
})
pages.public=async()=>{
 const base=location.pathname
 if(!/^\/s\/[A-Za-z0-9_-]+$/.test(base))throw Error('Invalid link')
 const data=await api(base)
 window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
 if(data.mode==='sheet')document.addEventListener('visibilitychange',async()=>{
  if(!document.hidden){
   try{display(await api(base))}catch{app.innerHTML='<p>This shared sheet is unavailable.</p>'}
  }
 })
 let activeGroup='',searchQuery=''
 function display(result:any){
  if(result.mode==='sheet'){
   if(!activeGroup)activeGroup=firstGroup(result.rows)
   app.innerHTML=`<div class="public-shell"><header class="spread">${brand}<span class="tag">View only</span></header><section class="content sheet-page"><div class="page-head"><div class="title-inline"><h1>${esc(result.term)}</h1><small id="pubMeta"></small></div><input id="pubSearch" type="search" autocomplete="off" value="${esc(searchQuery)}" placeholder="Search by name" aria-label="Search roster"></div><div class="tabs" id="pubTabs">${groups.map(([g,name])=>`<button type="button" data-g="${g}" class="${g===activeGroup?'active':''}">${esc(name)}</button>`).join('')}</div><div id="pubMatrix" style="flex:1;min-height:0;display:flex;flex-direction:column"></div></section></div>`
   const pubMatrix=el('#pubMatrix'),pubMeta=el('#pubMeta'),pubSearch=el<HTMLInputElement>('#pubSearch'),pubTabs=el('#pubTabs')
   const applyFilter=()=>{
    const q=searchQuery.toLowerCase().trim()
    pubMatrix.querySelectorAll<HTMLTableRowElement>('tbody tr').forEach(tr=>{
     tr.hidden=!!q&&!tr.textContent!.toLowerCase().includes(q)
    })
   }
   const drawGroup=()=>{
    const count=result.rows.filter((p:any)=>String(p.group)===activeGroup).length
    pubMeta.textContent=count+(count===1?' student':' students')
    pubMatrix.innerHTML=publicGrid(result,activeGroup)
    applyFilter()
   }
   pubTabs.onclick=e=>{
    const b=(e.target as HTMLElement).closest<HTMLButtonElement>('button[data-g]')
    if(!b)return
    activeGroup=b.dataset.g!
    pubTabs.querySelectorAll('button').forEach(x=>x.classList.toggle('active',x===b))
    drawGroup()
   }
   pubSearch.oninput=()=>{searchQuery=pubSearch.value;applyFilter()}
   pubMatrix.onclick=e=>{
    const tr=(e.target as HTMLElement).closest<HTMLTableRowElement>('tbody tr')
    if(!tr)return
    pubMatrix.querySelectorAll('tr.selected-row').forEach(x=>x.classList.remove('selected-row'))
    tr.classList.add('selected-row')
   }
   drawGroup()
   return
  }
  app.innerHTML='<header class="spread">'+brand+'<span class="tag">View only</span></header><section class="content">'+title(result.term,'Semester attendance and fines',btn('Clear','retry'))+
  publicGrid(result)+absenceSummary(result)+'</section>'
 }
 if(data.mode==='sheet')return display(data)
 app.innerHTML=shell('<h1>Check your fines</h1><p>'+esc(data.term)+'</p><form autocomplete="off">'+field('number','Student ID number')+field('surname','Surname')+submit('View my attendance')+'</form>')
 bind(el('form'),async d=>display(await api(base+'/lookup',d)))
}
