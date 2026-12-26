import {actions,api,app,bind,brand,btn,check,el,esc,field,form,load,modal,money,notify,shell,show,stamp,submit,title} from './ui'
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
async function decodeImage(file:File):Promise<{source:CanvasImageSource,width:number,height:number,close?:()=>void}>{
 if(typeof createImageBitmap==='function'){
  try{
   const bitmap=await createImageBitmap(file)
   return {source:bitmap,width:bitmap.width,height:bitmap.height,close:()=>bitmap.close()}
  }catch{}
 }
 const dataUrl=await new Promise<string>((resolve,reject)=>{
  const reader=new FileReader()
  reader.onload=()=>resolve(String(reader.result||''))
  reader.onerror=()=>reject(Error('Could not read image file.'))
  reader.readAsDataURL(file)
 })
 const img=await new Promise<HTMLImageElement>((resolve,reject)=>{
  const elImg=new Image()
  elImg.onload=()=>resolve(elImg)
  elImg.onerror=()=>reject(Error('Could not read image file.'))
  elImg.src=dataUrl
 })
 return {source:img,width:img.naturalWidth,height:img.naturalHeight}
}
async function compressImage(file:File):Promise<{mime:'image/jpeg',data:string}>{
 if(!file.type.startsWith('image/')&&!(!file.type&&/\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name)))
  throw Error('Please choose image files only.')
 const decoded=await decodeImage(file)
 try{
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d')
  if(!ctx) throw Error('Could not process image in this browser.')
  const maxBytes=180*1024
  for(const maxDim of [1280,960,720]){
   const scale=Math.min(1,maxDim/Math.max(decoded.width||1,decoded.height||1))
   canvas.width=Math.max(1,Math.round((decoded.width||1)*scale))
   canvas.height=Math.max(1,Math.round((decoded.height||1)*scale))
   ctx.fillStyle='#ffffff'
   ctx.fillRect(0,0,canvas.width,canvas.height)
   ctx.drawImage(decoded.source,0,0,canvas.width,canvas.height)
   for(const quality of [0.78,0.62,0.48,0.35]){
    const blob=await new Promise<Blob|null>(res=>canvas.toBlob(res,'image/jpeg',quality))
    if(blob&&blob.size>0&&blob.size<=maxBytes){
     const bytes=new Uint8Array(await blob.arrayBuffer())
     let bin=''
     for(let i=0;i<bytes.length;i+=8192) bin+=String.fromCharCode(...bytes.subarray(i,i+8192))
     return {mime:'image/jpeg',data:btoa(bin)}
    }
    if(maxDim>720&&quality===0.78&&blob&&blob.size>360*1024) break
   }
  }
  throw Error('Could not compress image under 180 KB. Choose a smaller image.')
 }finally{
  decoded.close?.()
 }
}
function appealStatusTag(status:string){
 if(status==='approved') return '<span class="tag status-approved">Reviewed</span>'
 if(status==='rejected') return '<span class="tag status-rejected">Rejected</span>'
 return '<span class="tag status-pending">Not yet reviewed</span>'
}
function absenceSummary(result:any,isPreview=false){
 const row=result.rows?.[0]
 if(!row)return ''
 const list:any[]=result.absences||[]
 const appealList:any[]=result.appeals||[]
 const payments=row.paid!==undefined
 const stats=`<div class="row"><div class="stat"><small>Total fines</small><strong>${money(row.fines)}</strong></div>${payments?`<div class="stat"><small>Paid</small><strong>${money(row.paid)}</strong></div><div class="stat"><small>Balance</small><strong>${money(row.due)}</strong></div>`:''}</div>`
 const items=list.length?`<ul class="absences">${list.map(a=>{
  const missed=a.missed?.length?' · Missed: '+esc(a.missed.map(kindLabel).join(', ')):''
  if(!isPreview&&a.appealOpen){
   const until=a.appealDeadline?`<small>Appeal open until ${esc(new Date(a.appealDeadline).toLocaleDateString('en-PH',{dateStyle:'medium'}))}</small>`:''
   return `<li class="absence-expandable"><details class="absence-drop"><summary><div class="grow"><strong>${esc(a.title)}</strong><small>${esc(a.date)}${missed}</small>${until}</div><strong class="money">${money(a.fee)}</strong></summary><div class="absence-actions">${btn('Upload proof of attendance','uploadProof:'+a.dayId)}</div></details></li>`
  }
  let action=''
  if(!isPreview){
   if(a.appealPending){
    action='<div class="absence-actions"><span class="tag status-pending">Appeal pending</span></div>'
   }else if(!a.appealSubmitted&&a.missed?.length&&a.appealDeadline!=null&&Date.now()>a.appealDeadline){
    action='<div class="absence-actions"><small>Appeal window closed</small></div>'
   }
  }
  return `<li><div class="grow"><strong>${esc(a.title)}</strong><small>${esc(a.date)}${missed}</small>${action}</div><strong class="money">${money(a.fee)}</strong></li>`
 }).join('')}</ul>`:''
 const appealsBlock=appealList.length?`<div class="appeals-sub stack"><h3>Appeals</h3><ul class="absences">${appealList.map(a=>{
  const cls=a.status==='approved'?' class="appeal-approved"':a.status==='rejected'?' class="appeal-rejected"':''
  const marked=a.approvedCheckpoints?.length?`<small>Marked present: ${esc(a.approvedCheckpoints.map(kindLabel).join(', '))}</small>`:''
  const remarks=a.remarks?`<small>Remarks: ${esc(a.remarks)}</small>`:''
  return `<li${cls}><div class="grow"><strong>${esc(a.title)}</strong><small>${esc(a.date)} · Submitted ${esc(stamp(a.createdAt))}</small>${marked}${remarks}</div>${appealStatusTag(a.status)}</li>`
 }).join('')}</ul></div>`:''
 return `<section class="card stack" id="absenceSummary"><div class="spread"><div><h2>Absences</h2><p>${list.length?list.length+(list.length===1?' event with missed checks':' events with missed checks'):'No absences recorded.'}</p></div>${stats}</div>${items}${appealsBlock}</section>`
}
function projection(result:any,group?:string){
 if(result.mode==='sheet'){
  const active=group||firstGroup(result.rows)
  const tabs=`<div class="tabs" data-preview-tabs>${groups.map(([g,name])=>`<button type="button" data-g="${g}" class="${g===active?'active':''}">${esc(name)}</button>`).join('')}</div>`
  return tabs+`<div id="previewGrid">${publicGrid(result,active)}</div>`
 }
 return publicGrid(result)+absenceSummary(result,true)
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
pages.shares=v=>load(path(),({shares})=>{
 activeShares=shares
 const open=s.term.state==='open'
 const lookupRow=shares.find((x:any)=>x.mode==='lookup'&&x.active)
 const sheetRow=shares.find((x:any)=>x.mode==='sheet'&&x.active)
 const lookupCard=`<section class="card stack"><h2>${label('lookup')}</h2><p>${lookupRow?'Active · '+(lookupRow.payments?'Payments visible':'Payments hidden'):'Inactive'}</p><p>Students access this from the main sign-in page using their ID number and surname.</p><div class="row">${lookupRow?btn('Deactivate','deactivateLookup:'+lookupRow.id,'danger'):(open?btn('Activate','activateLookup','primary'):'')}</div></section>`
 const sheetCard=`<section class="card stack"><h2>${label('sheet')}</h2><p>${sheetRow?'Sharing enabled · '+(sheetRow.payments?'Payments visible':'Payments hidden'):'Sharing disabled'}</p><p>Anyone with the link can view the entire semester.</p><div class="row">${sheetRow?btn('Copy link','copyShare:'+sheetRow.id)+btn('Unshare','unshare:'+sheetRow.id,'danger')+(open?btn('Replace link','rotate:'+sheetRow.id):''):(open?btn('＋ Create link','newShare','primary'):'')}</div></section>`
 v.innerHTML=title('Sharing','Read-only access for '+s.term.year+' · '+s.term.semester)+'<div class="cards">'+lookupCard+sheetCard+'</div>'
},()=>v.isConnected)
actions.copyShare=async(id,button)=>{
 const row=activeShares.find((x:any)=>x.id===id)
 if(!row?.url)return notify('Select Replace link once to enable copying this link.')
 await navigator.clipboard.writeText(new URL(row.url,location.origin).href)
 button.textContent='Copied'
}
actions.activateLookup=()=>form('Activate individual lookup',check('payments','Show payments and remaining balance'),'Preview fields',async d=>{
 const body={mode:'lookup',payments:!!d.payments}
 const preview=await api(path()+'/preview?mode=lookup&payments='+(body.payments?'1':'0'))
 form('Confirm activation','<p>Individual lookup · '+esc(s.term.year)+' · '+esc(s.term.semester)+'</p>'+
 '<p>Example of an individual result</p>'+projection(preview)+
 '<p>Private IDs, history and staff accounts stay hidden.</p>','Activate',async()=>{
  await api(path(),body)
  await saved('Individual lookup activated')
 },true)
})
actions.deactivateLookup=id=>form('Deactivate individual lookup','<p>Students will no longer be able to view attendance or submit appeals from the main site.</p>','Deactivate',async()=>{
 await api(path()+'/'+id+'/revoke',{});await saved('Individual lookup deactivated')
})
actions.newShare=()=>form('Create a whole sheet link',check('payments','Show payments and remaining balance'),'Preview fields',async d=>{
 const body={mode:'sheet',payments:!!d.payments}
 const preview=await api(path()+'/preview?mode=sheet&payments='+(body.payments?'1':'0'))
 form('Confirm sharing','<p>'+label(body.mode)+' · '+esc(s.term.year)+' · '+esc(s.term.semester)+'</p>'+
 '<p>Everyone with this link can view the following rows</p>'+projection(preview)+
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
let publicBound=false
pages.public=async()=>{
 const isLookupRoute=location.pathname==='/lookup'
 const base=isLookupRoute?'/lookup':location.pathname
 const lookupPath=isLookupRoute?'/lookup':base+'/lookup'
 if(!isLookupRoute&&!/^\/s\/[A-Za-z0-9_-]+$/.test(base))throw Error('Invalid link')
 let data:any
 try{data=await api(base)}
 catch(err){
  if(isLookupRoute){
   app.innerHTML=shell('<h1>Individual lookup</h1><p>Individual lookup is not currently active.</p><p style="margin-top:20px"><a href="/" data-spa>← Back to sign in</a></p>')
   return
  }
  throw err
 }
 if(!publicBound){
  publicBound=true
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
 }
 if(data.mode==='sheet')document.addEventListener('visibilitychange',async()=>{
  if(!document.hidden&&location.pathname===base){
   try{display(await api(base))}catch{app.innerHTML='<p>This shared sheet is unavailable.</p>'}
  }
 })
 let activeGroup='',searchQuery='',creds:{number:string,surname:string}|null=null,lastResult:any=null
 function display(result:any){
  lastResult=result
  if(result.mode==='sheet'){
   if(!activeGroup)activeGroup=firstGroup(result.rows)
   app.innerHTML=`<div class="public-shell"><header class="spread">${brand}<span class="tag">View only</span></header><section class="content sheet-page"><div class="page-head"><div class="title-inline"><h1>${esc(result.term)}</h1><small id="pubMeta"></small></div><input id="pubSearch" type="search" autocomplete="off" value="${esc(searchQuery)}" placeholder="Search by name" aria-label="Search roster"></div><div class="tabs" id="pubTabs">${groups.map(([g,name])=>`<button type="button" data-g="${g}" class="${g===activeGroup?'active':''}">${esc(name)}</button>`).join('')}</div><div id="pubMatrix" style="flex:1;min-height:0;display:flex;flex-direction:column"></div></section></div>`
   const pubMatrix=el('#pubMatrix'),pubMeta=el('#pubMeta'),pubSearch=el<HTMLInputElement>('#pubSearch'),pubTabs=el('#pubTabs')
   let cachedRows:{tr:HTMLTableRowElement,name:string}[]=[],activeTr:HTMLTableRowElement|null=null
   const applyFilter=()=>{
    const q=searchQuery.toLowerCase().trim()
    for(const item of cachedRows)item.tr.hidden=!!q&&!item.name.includes(q)
   }
   const drawGroup=()=>{
    const count=result.rows.filter((p:any)=>String(p.group)===activeGroup).length
    pubMeta.textContent=count+(count===1?' student':' students')
    pubMatrix.innerHTML=publicGrid(result,activeGroup)
    activeTr=null
    cachedRows=Array.from(pubMatrix.querySelectorAll<HTMLTableRowElement>('tbody tr')).map(tr=>({tr,name:(tr.cells[0]?.textContent||'').toLowerCase()}))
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
    activeTr?.classList.remove('selected-row')
    tr.classList.add('selected-row')
    activeTr=tr
   }
   drawGroup()
   return
  }
  app.innerHTML='<header class="spread">'+brand+'<span class="tag">View only</span></header><section class="content">'+title(result.term,'Semester attendance and fines',btn('Clear','retry'))+
  publicGrid(result)+absenceSummary(result,false)+'</section>'
 }
 actions.uploadProof=dayId=>{
  if(!creds||!lastResult) return
  const absence=(lastResult.absences||[]).find((a:any)=>a.dayId===dayId)
  if(!absence) return
  form('Upload proof of attendance',
   `<p><strong>${esc(absence.title)}</strong> · ${esc(absence.date)}</p>`+
   (absence.missed?.length?`<small>Missed: ${esc(absence.missed.map(kindLabel).join(', '))}</small>`:'')+
   `<label>Proof image(s)<input type="file" name="files" accept="image/*" multiple required></label><small>Up to 2 photos. Images are compressed automatically before upload.</small>`+
   `<label>Note (optional)<textarea name="note" rows="3" maxlength="500" autocomplete="off" placeholder="Optional note explaining your attendance..."></textarea></label>`,
   'Submit proof',async(d,f)=>{
    const files=Array.from(el<HTMLInputElement>('[name=files]',f).files||[])
    if(files.length<1||files.length>2) throw Error('Choose 1 or 2 proof images.')
    const images=await Promise.all(files.map(compressImage))
    await api(base+'/appeals',{...creds,dayId,note:(d.note||'').trim(),images})
    modal.close()
    notify('Proof submitted for review')
    try{display(await api(lookupPath,creds))}
    catch{notify('Proof submitted. Reload to see updated status.')}
   })
 }
 if(data.mode==='sheet')return display(data)
 app.innerHTML=shell('<h1>Check your fines</h1><p>'+esc(data.term)+'</p><form autocomplete="off">'+field('number','Student ID number')+field('surname','Surname')+submit('View my attendance')+'</form>'+(isLookupRoute?'<p style="margin-top:20px"><small><a href="/" data-spa>← Staff sign in</a></small></p>':''))
 bind(el('form'),async d=>{
  const next={number:d.number,surname:d.surname}
  const result=await api(lookupPath,next)
  creds=next
  display(result)
 })
}
