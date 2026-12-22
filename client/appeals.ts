import {actions,api,btn,el,empty,esc,modal,notify,show,stamp,title} from './ui'
import {groups,pages,saved,state as s} from './state'
import {kindLabel} from './events'
import {eventHeaders} from './sheet'

let tab:'pending'|'reviewed'='pending'
let cachedTermId='',cachedAppeals:any[]=[]
const groupName=(g:string)=>groups.find(([k])=>k===g)?.[1]||g

function statusBadge(status:string){
 if(status==='approved') return '<span class="tag status-approved">Approved</span>'
 if(status==='rejected') return '<span class="tag status-rejected">Disapproved</span>'
 return '<span class="tag status-pending">Pending</span>'
}

function checkpointTable(appeal:any,checkpoints:any[],editable:boolean){
 const {heads,orderedDays}=eventHeaders([{date:appeal.dayDate,title:appeal.dayTitle,checkpoints}])
 const ordered=orderedDays[0].checks
 const cells=ordered.map((c:any)=>{
  const label=esc(appeal.dayTitle+', '+kindLabel(c.kind))
  if(c.value==='checked'){
   return `<td><input type="checkbox" checked disabled aria-label="${label}" title="${label}"></td>`
  }
  if(c.value==='excused'){
   return '<td>Excused</td>'
  }
  if(!editable){
   return `<td><input type="checkbox" disabled aria-label="${label}" title="${label}"></td>`
  }
  return `<td><input type="checkbox" name="cp" value="${esc(c.id)}" aria-label="${label}" title="${label}"></td>`
 }).join('')
 return `<div class="sheet"><table class="grid"><thead>${heads.map(h=>'<tr>'+h+'</tr>').join('')}</thead><tbody><tr>${cells}</tr></tbody></table></div>`
}

function dataUrlToBlob(mime:string,base64:string){
 const bin=atob(base64)
 const bytes=new Uint8Array(bin.length)
 for(let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i)
 return new Blob([bytes],{type:mime})
}

function renderAppealsList(v:HTMLElement,appeals:any[]){
 const pending=appeals.filter((a:any)=>a.status==='pending')
 const reviewed=appeals.filter((a:any)=>a.status!=='pending')
 const list=tab==='pending'?pending:reviewed
 const cards=list.length?list.map((a:any)=>{
  const cls=a.status==='approved'?' appeal-approved':a.status==='rejected'?' appeal-rejected':''
  const photos=a.imageCount+(a.imageCount===1?' photo':' photos')
  const details=[
   a.note?`<p><strong>Student note:</strong> ${esc(a.note)}</p>`:'',
   a.approvedCheckpoints?.length?`<small>Marked present: ${esc(a.approvedCheckpoints.map(kindLabel).join(', '))}</small>`:'',
   a.remarks?`<small>Remarks: ${esc(a.remarks)}</small>`:'',
   a.reviewerName&&a.reviewedAt?`<small>Reviewed by ${esc(a.reviewerName)} · ${esc(stamp(a.reviewedAt))}</small>`:''
  ].filter(Boolean).join('')
  return `<article class="card stack${cls}"><div class="spread"><div><strong>${esc(a.studentName)}</strong> · ${esc(a.studentNumber)} <span class="tag">${esc(groupName(a.group))}</span><p>${esc(a.dayTitle)} · ${esc(a.dayDate)} · Submitted ${esc(stamp(a.createdAt))} · ${esc(photos)}</p></div><div class="row">${statusBadge(a.status)}${btn(a.status==='pending'?'Review':'View','reviewAppeal:'+a.id,a.status==='pending'?'primary':'')}</div></div>${details}</article>`
 }).join(''):empty(
  tab==='pending'?'No pending appeals':'No reviewed appeals',
  tab==='pending'?'Student proof submissions will appear here for review.':'Approved and disapproved appeals will appear here.'
 )
 v.innerHTML=title('Appeals','Proof of attendance submitted by students for '+s.term.year+' · '+s.term.semester)+
  `<div class="tabs">${btn('Pending ('+pending.length+')','appealTab:pending',tab==='pending'?'active':'')}${btn('Approved / Disapproved ('+reviewed.length+')','appealTab:reviewed',tab==='reviewed'?'active':'')}</div>`+
  `<div class="stack">${cards}</div>`
}

pages.appeals=async v=>{
 const termId=s.term.id
 const {appeals}=await api('/terms/'+termId+'/appeals')
 if(!v.isConnected) return
 cachedTermId=termId;cachedAppeals=appeals
 renderAppealsList(v,appeals)
 actions.appealTab=next=>{
  tab=next==='reviewed'?'reviewed':'pending'
  if(v.isConnected&&cachedTermId===s.term?.id) renderAppealsList(v,cachedAppeals)
  else return s.render()
 }
}

actions.reviewAppeal=async id=>{
 const {appeal,checkpoints,images}=await api('/appeals/'+id)
 const editable=appeal.status==='pending'&&s.term.state==='open'&&appeal.dayState==='finalized'
 const imgHtml=images.length?`<div class="proof-grid">${images.map((img:any,i:number)=>`<img src="data:${esc(img.mime)};base64,${esc(img.data)}" alt="Proof ${i+1}" data-img="${i}" title="Click to open full size">`).join('')}</div>`:'<small>'+(appeal.status==='pending'?'No images attached.':'Proof photos cleared after review retention.')+'</small>'
 const reviewInfo=appeal.status!=='pending'
  ? `<div class="stack"><div class="row">${statusBadge(appeal.status)}${appeal.reviewerName&&appeal.reviewedAt?`<small>Reviewed by ${esc(appeal.reviewerName)} · ${esc(stamp(appeal.reviewedAt))}</small>`:''}</div>${appeal.approvedCheckpoints?.length?`<small>Marked present: ${esc(appeal.approvedCheckpoints.map(kindLabel).join(', '))}</small>`:''}${appeal.remarks?`<p><strong>Remarks:</strong> ${esc(appeal.remarks)}</p>`:''}<div>${btn('Close','close')}</div></div>`
  : editable
   ? `<label>Feedback / remarks (optional)<textarea id="appealRemarks" rows="2" maxlength="500" autocomplete="off" placeholder="Optional feedback for the student..."></textarea></label><div id="appealErr" class="error" role="alert"></div><div class="row">${btn('Approve selected','decideAppeal:approved','primary')}${btn('Disapprove','decideAppeal:rejected','danger')}</div>`
   : `<p><small>${appeal.dayState!=='finalized'?'This event must be finalized before approving.':'This semester is closed to edits.'}</small></p><div>${btn('Close','close')}</div>`
 const body=`<div class="stack">
  <div class="spread"><div><strong>${esc(appeal.studentName)}</strong> · ${esc(appeal.studentNumber)} <span class="tag">${esc(groupName(appeal.group))}</span><p>${esc(appeal.dayTitle)} · ${esc(appeal.dayDate)} · Submitted ${esc(stamp(appeal.createdAt))}</p></div>${statusBadge(appeal.status)}</div>
  ${appeal.note?`<p><strong>Student note:</strong> ${esc(appeal.note)}</p>`:''}
  ${imgHtml}
  <div><h3>${editable?'Select checkpoints to mark present':'Event attendance'}</h3>${editable?'<small>Missed checks are selectable. Fines adjust automatically on approval.</small>':''}</div>
  ${checkpointTable(appeal,checkpoints,editable)}
  ${reviewInfo}
 </div>`
 show(appeal.status==='pending'?'Review appeal':'Appeal details',body,true)
 modal.querySelectorAll<HTMLImageElement>('img[data-img]').forEach(img=>{
  img.onclick=()=>{
   const entry=images[Number(img.dataset.img)]
   if(!entry) return
   const url=URL.createObjectURL(dataUrlToBlob(entry.mime,entry.data))
   window.open(url,'_blank','noopener')
   setTimeout(()=>URL.revokeObjectURL(url),60000)
  }
 })
 let pendingKey='',pendingSig=''
 actions.decideAppeal=async decision=>{
  const errEl=el('#appealErr',modal)
  errEl.textContent=''
  const checked=Array.from(modal.querySelectorAll<HTMLInputElement>('input[name=cp]:checked')).map(x=>x.value)
  if(decision==='approved'&&!checked.length){errEl.textContent='Select at least one missed check to approve.';return}
  const remarks=el<HTMLTextAreaElement>('#appealRemarks',modal).value.trim()
  const payload={decision,checkpoints:decision==='approved'?checked:[],remarks,version:appeal.version}
  const sig=JSON.stringify(payload)
  if(sig!==pendingSig){pendingSig=sig;pendingKey=crypto.randomUUID()}
  const buttons=Array.from(modal.querySelectorAll<HTMLButtonElement>('[data-do^="decideAppeal:"]'))
  buttons.forEach(b=>b.disabled=true)
  try{
   await api('/appeals/'+id+'/review',payload,'POST',pendingKey)
   await saved(decision==='approved'?'Appeal approved':'Appeal disapproved')
  }catch(err:any){
   if(errEl.isConnected&&modal.open) errEl.textContent=err?.message||String(err)
   else notify(err?.message||String(err))
   buttons.forEach(b=>b.disabled=false)
  }
 }
}
