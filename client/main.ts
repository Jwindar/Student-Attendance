import './admin'
import {hasPending,renderPending} from './sheet'
import './appeals'
import './finance'
import './sharing'
import './imports'
import './backup'
import './history'
import {actions,api,app,bind,brand,btn,el,empty,esc,field,modal,notify,options,shell,submit} from './ui'
import {state as s,can,admin,pages,refresh} from './state'

const nav:Record<string,string[]>={
 sheet:['Attendance','M4 5h16v15H4zM4 10h16M9 10v10M7 3v4m10-4v4'],
 appeals:['Appeals','M9 12l2 2 4-4M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z'],
 days:['Events','M4 4h16v16H4zM8 9h8M8 14h5'],
 roster:['Roster','M15 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 21v-3a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v3'],
 summary:['Summary','M4 4v16h16M9 15v-4m5 4V5m5 10V9'],
 history:['History','M3 11a9 9 0 1 1 2 7M3 4v7h6M12 7v6l4 2'],
 shares:['Sharing','M10 13a5 5 0 0 1 0-7l2-2a5 5 0 1 1 7 7l-2 2M14 11a5 5 0 0 1 0 7l-2 2a5 5 0 1 1-7-7l2-2'],
 terms:['Semesters','M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5'],
 accounts:['Accounts','M12 3l8 3v5q0 6-8 10-8-4-8-10V6zM8 11l3 3 5-5'],
 settings:['Settings','M4 7h6m4 0h6M4 17h10m4 0h2M10 5h4v4h-4zM14 15h4v4h-4z']
}
async function start(user:any,terms?:any[],department?:string){
 s.user=user
 if(department!==undefined)s.department=department
 if(terms!==undefined){
  s.terms=terms
 }else{
  const [{terms:t},settings]=await Promise.all([api('/terms'),admin()?api('/settings'):null])
  s.terms=t
  if(settings)s.department=settings.department
 }
 try{s.collapsed=localStorage.getItem('rollbook.sidebar')==='1'}catch{s.collapsed=false}
 s.render=render
 await render()
}
async function boot(){
 if(location.pathname==='/lookup'||location.pathname.startsWith('/s/'))return pages.public(app)
 const {setup,user,terms,department}=await api('/session?boot=1')
 if(!user){
 app.innerHTML=shell(`<div class="eyebrow">Department workspace</div><h1 style="margin:12px 0">${setup?'Set up Rollbook':'Welcome back'}</h1><p>${setup?'Create the first administrator for this installation.':'Sign in to manage attendance and collections.'}</p>
 <form autocomplete="off">${setup?field('secret','Private setup secret','','password','required autocomplete="new-password"')+field('name','Full name'):''}${field('login','ID number')}${field('password','Password','','password',setup?'required minlength="15" autocomplete="new-password"':'required')}${submit(setup?'Create administrator':'Sign in  →')}</form>
 <p style="margin-top:30px"><small>${setup?'Use the secret configured during installation.':'<a href="/lookup" data-spa>Individual lookup</a>'}</small></p>`)
 bind(el('form'),async v=>{
  const res=await api((setup?'/setup':'/sessions')+'?boot=1',v)
  await start(res.user,res.terms,res.department)
 })
 return
 }
 await start(user,terms,department)
}
document.addEventListener('click',e=>{
 const a=(e.target as HTMLElement).closest<HTMLAnchorElement>('a[data-spa]')
 if(!a||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return
 e.preventDefault()
 if(a.pathname!==location.pathname){history.pushState(null,'',a.href);void boot()}
})
window.addEventListener('popstate',()=>{void boot()})
let renderId=0,lastAllowed='',lastTermsKey='',lastTermId='',lastDept='',lastPage=''
function ensureShell(){
 let shellEl=app.querySelector<HTMLElement>('.shell')
 if(shellEl)return shellEl
 const toggle=`<button type="button" class="plain sidebar-toggle" data-do="toggleSidebar" aria-label="Toggle sidebar" aria-expanded="${!s.collapsed}" title="${s.collapsed?'Expand sidebar':'Minimize sidebar'}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></svg></button>`
 app.innerHTML=`<div class="shell${s.collapsed?' collapsed':''}"><aside>${brand}<nav></nav><div class="profile"><div><strong>${esc(s.user.name)}</strong><p>${esc(s.user.role)}</p></div>${btn('Sign out','logout','plain')}</div></aside><section style="min-width:0"><header class="spread"><div class="row">${toggle}<strong id="deptName"></strong></div><div class="row"><span id="sync" role="status"></span><select id="semester" aria-label="Semester" hidden></select></div></header><div id="view" class="content"></div></section></div>`
 lastAllowed='';lastTermsKey='';lastTermId='';lastDept='';lastPage=''
 shellEl=el('.shell',app)
 el<HTMLSelectElement>('#semester',shellEl).onchange=e=>{s.term=s.terms.find((t:any)=>t.id===(e.target as HTMLSelectElement).value);refresh()}
 return shellEl
}
async function render(reload=false){
 const id=++renderId
 modal.close()
 if(reload||!s.terms){
  const {terms}=await api('/terms')
  if(id!==renderId)return
  s.terms=terms
 }
 const terms=s.terms
 s.term=terms.find((t:any)=>t.id===s.term?.id)||terms.find((t:any)=>t.active)||terms[0]
 const allowed=Object.keys(nav).filter(k=>admin()||({sheet:can('read'),appeals:can('check'),summary:can('finance'),roster:can('roster')} as any)[k])
 if(!s.term&&admin()&&!['settings','accounts'].includes(s.page))s.page='terms'
 if(!allowed.includes(s.page))s.page=allowed[0]
 const shellEl=ensureShell()
 shellEl.classList.toggle('collapsed',!!s.collapsed)
 const dept=s.department||'Student attendance'
 if(dept!==lastDept){el('#deptName',shellEl).textContent=dept;lastDept=dept}
 const navEl=el('nav',shellEl)
 const allowedKey=allowed.join(',')
 if(allowedKey!==lastAllowed){
  navEl.innerHTML=allowed.map(k=>`<button data-do="page:${k}" class="${s.page===k?'active':''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${nav[k][1]}"/></svg>${nav[k][0]}</button>`).join('')
  lastAllowed=allowedKey
  lastPage=s.page
  navEl.querySelector('button.active')?.scrollIntoView({inline:'nearest',block:'nearest'})
 }else{
  navEl.querySelectorAll<HTMLButtonElement>('button').forEach(b=>b.classList.toggle('active',b.dataset.do==='page:'+s.page))
  if(s.page!==lastPage){
   lastPage=s.page
   navEl.querySelector('button.active')?.scrollIntoView({inline:'nearest',block:'nearest'})
  }
 }
 const semEl=el<HTMLSelectElement>('#semester',shellEl)
 if(!s.term){
  semEl.hidden=true;lastTermsKey='';lastTermId=''
 }else{
  semEl.hidden=false
  const termsKey=terms.map((t:any)=>t.id+':'+t.year+':'+t.semester+':'+t.state).join('|')
  if(termsKey!==lastTermsKey){
   semEl.innerHTML=options(terms.map((t:any)=>[t.id,t.year+' · '+t.semester+(t.state==='open'?'':' · '+t.state)]),s.term.id)
   lastTermsKey=termsKey;lastTermId=s.term.id
  }else if(s.term.id!==lastTermId){
   semEl.value=s.term.id;lastTermId=s.term.id
  }
 }
 renderPending()
 const oldView=el('#view',shellEl)
 const view=document.createElement('div')
 view.id='view'
 view.className='content'+(s.page==='sheet'?' sheet-page':'')
 oldView.replaceWith(view)
 if(!s.term&&!['accounts','settings','terms'].includes(s.page)){view.innerHTML=empty('No semester yet','Ask an administrator to open a semester.');return}
 if(!pages[s.page]){view.innerHTML=empty('No access','Ask an administrator to review your permissions.');return}
 try{await pages[s.page](view)}catch(e){if(view.isConnected)view.innerHTML=empty('Could not load this view',String(e),btn('Retry','refresh'))}
}
actions.refresh=refresh
actions.page=id=>{s.page=id;return render()}
actions.toggleSidebar=(_,button)=>{
 s.collapsed=!s.collapsed
 try{localStorage.setItem('rollbook.sidebar',s.collapsed?'1':'0')}catch{}
 el('.shell')?.classList.toggle('collapsed',s.collapsed)
 button.setAttribute('aria-expanded',String(!s.collapsed))
 button.title=s.collapsed?'Expand sidebar':'Minimize sidebar'
}
actions.logout=async()=>{
 if(hasPending())return notify('Finish saving attendance before signing out.')
 await api('/sessions',{},'DELETE')
 location.reload()
}
boot().catch(e=>{app.innerHTML=empty('Could not open Rollbook',String(e),btn('Retry','retry'))})
actions.retry=()=>location.reload()
