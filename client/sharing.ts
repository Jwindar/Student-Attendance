import {actions,api,app,bind,brand,btn,check,el,esc,field,form,modal,money,select,shell,show,submit,table,title,studentLabel} from './ui'
import {state as s,pages,refresh,saved} from './state'
const path=()=>'/terms/'+s.term.id+'/shares'
const label=(mode:string)=>mode==='lookup'?'Individual lookup':'Whole sheet'
function projection(result:any){
 const rows=result.rows
 const paid=rows.some((p:any)=>p.paid!==undefined)
 return table(['Name','Group',...result.headers,'Fines',...(paid?['Paid','Balance']:[])],rows.map((p:any)=>[esc(p.name),esc(p.group),...p.checks.map(esc),money(p.fines),...(paid?[money(p.paid),money(p.due)]:[])]))
}
function reveal(value:string,heading:string){
 show(heading,'<p>Save this privately. It will not be shown again.</p><textarea readonly id="shared"></textarea>'+btn('Copy','copyLink','primary'))
 el<HTMLTextAreaElement>('#shared').value=value
 actions.copyLink=async(_,button)=>{await navigator.clipboard.writeText(value);button.textContent='Copied'}
}
async function publish(data:any,suffix=''){
 const result=await api(path()+suffix,data)
 await refresh()
 if(!result.url)throw Error('The link was already issued. Select Replace link to get a fresh one.')
 reveal(new URL(result.url,location.origin).href,'New semester link')
}
pages.shares=async v=>{
 const {shares}=await api(path())
 const open=s.term.state==='open'
 v.innerHTML=title('Sharing','Read-only links for '+s.term.year+' · '+s.term.semester,open?btn('＋ Create link','newShare','primary'):'')+
 '<div class="cards">'+['lookup','sheet'].map(mode=>{
 const row=shares.find((x:any)=>x.mode===mode&&x.active)
 return '<section class="card stack"><h2>'+label(mode)+'</h2><p>'+(row?'Sharing enabled · '+(row.payments?'Payments visible':'Payments hidden'):'Sharing disabled')+'</p><p>'+(mode==='sheet'?'Anyone with the link can view the entire semester.':'Each student enters their ID number and private access code.')+'</p><div class="row">'+(row?btn('Unshare','unshare:'+row.id,'danger')+(open?btn('Replace link','rotate:'+row.id)+(mode==='lookup'?btn('Issue code','code'):''):''):'')+'</div></section>'
 }).join('')+'</div>'
}
actions.newShare=()=>form('Create a semester link',select('mode','Who can see attendance?', [['lookup','Individual lookup'],['sheet','Anyone with the link · whole sheet']])+check('payments','Show payments and remaining balance'),'Preview fields',async d=>{
 const body={mode:d.mode,payments:!!d.payments}
 const preview=await api(path()+'/preview?mode='+body.mode+'&payments='+(body.payments?'1':'0'))
 form('Confirm sharing','<p>'+label(body.mode)+' · '+esc(s.term.year)+' · '+esc(s.term.semester)+'</p>'+
 '<p>'+(body.mode==='lookup'?'Example of an individual result':'Everyone with this link can view the following rows')+'</p>'+projection(preview)+
 '<p>Private IDs, history and staff accounts stay hidden.</p>','Enable link',()=>publish(body),true)
})
actions.rotate=id=>form('Replace link','<p>The current link will stop working immediately.</p>','Replace',()=>publish({},'/'+id+'/rotate'))
actions.unshare=id=>form('Disable sharing','<p>All visitors using this link will lose access.</p>','Unshare',async()=>{
 await api(path()+'/'+id+'/revoke',{});await saved('Link disabled')
})
actions.code=async()=>{
 const {codeVersions}=await api(path())
 const members=(await Promise.all(['1','2','3','4','officers'].map(g=>api('/terms/'+s.term.id+'/roster?group='+g)))).flatMap(x=>x.members)
 if(!members.length)throw Error('Add students to this semester first.')
 form('Issue private code',select('person','Student',members.map(p=>[p.id,studentLabel(p)]))+'<p>Any previous code for this student will stop working.</p>','Issue code',async d=>{
 const {code}=await api('/terms/'+s.term.id+'/people/'+d.person+'/code',{version:codeVersions[d.person]??0})
 if(!code)throw Error('The code was already issued. Issue a new code to replace it.')
 reveal(code,'Private student code')
 })
}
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
 function display(result:any){
 app.innerHTML='<header class="spread">'+brand+'<span class="tag">View only</span></header><section class="content">'+title(result.term,'Semester attendance and fines',result.mode==='lookup'?btn('Clear','retry'):'')+
 projection(result)+'</section>'
 }
 if(data.mode==='sheet')return display(data)
 app.innerHTML=shell('<h1>Check your fines</h1><p>'+esc(data.term)+'</p><form>'+field('number','Student ID number')+field('code','Private access code','','password','required autocomplete="off"')+submit('View my attendance')+'</form>')
 bind(el('form'),async d=>display(await api(base+'/lookup',d)))
}