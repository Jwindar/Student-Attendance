import './admin'
import {hasPending,renderPending} from './sheet'
import './finance'
import './sharing'
import './imports'
import './backup'
import './history'
import {actions,api,app,bind,brand,btn,check,el,empty,esc,field,form,modal,notify,options,select,shell,submit,table,title,warn} from './ui'
import {state as s,groups,can,admin,pages,refresh} from './state'

const nav:Record<string,string[]>={
 sheet:['Attendance','M4 5h16v15H4zM4 10h16M9 10v10M7 3v4m10-4v4'],
 days:['Events','M4 4h16v16H4zM8 9h8M8 14h5'],
 roster:['Roster','M15 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 21v-3a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v3'],
 summary:['Summary','M4 4v16h16M9 15v-4m5 4V5m5 10V9'],
 history:['History','M3 11a9 9 0 1 1 2 7M3 4v7h6M12 7v6l4 2'],
 shares:['Sharing','M10 13a5 5 0 0 1 0-7l2-2a5 5 0 1 1 7 7l-2 2M14 11a5 5 0 0 1 0 7l-2 2a5 5 0 1 1-7-7l2-2'],
 terms:['Semesters','M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5'],
 accounts:['Accounts','M12 3l8 3v5q0 6-8 10-8-4-8-10V6zM8 11l3 3 5-5'],
 settings:['Settings','M4 7h6m4 0h6M4 17h10m4 0h2M10 5h4v4h-4zM14 15h4v4h-4z']
}
async function boot(){
 if(location.pathname==='/demo')return (await import('./demo')).demo()
 if(location.pathname.startsWith('/s/'))return pages.public(app)
 const {setup,user}=await api('/session')
 if(!user){
 app.innerHTML=shell(`<div class="eyebrow">Department workspace</div><h1 style="margin:12px 0">${setup?'Set up Rollbook':'Welcome back'}</h1><p>${setup?'Create the first administrator for this installation.':'Sign in to manage attendance and collections.'}</p>
 <form autocomplete="off">${setup?field('secret','Private setup secret','','password','required autocomplete="new-password"')+field('name','Full name'):''}${field('login','ID number')}${field('password','Password','','password',setup?'required minlength="15" autocomplete="new-password"':'required')}${submit(setup?'Create administrator':'Sign in  →')}</form>
 <p style="margin-top:30px"><small>${setup?'Use the secret configured during installation.':'Checking your fines? Open the semester link shared by your department.'}</small></p><p style="margin-top:16px"><a href="/demo">Try a practice sheet →</a></p>`)
 bind(el('form'),async v=>{await api(setup?'/setup':'/sessions',v);location.reload()})
 return
 }
 s.user=user
 if(admin())s.department=(await api('/settings')).department
 try{s.collapsed=localStorage.getItem('rollbook.sidebar')==='1'}catch{s.collapsed=false}
 s.render=render
 await render()
}
let renderId=0
async function render(){
 const id=++renderId
 modal.close()
 const {terms}=await api('/terms')
 if(id!==renderId)return
 s.terms=terms
 s.term=terms.find((t:any)=>t.id===s.term?.id)||terms.find((t:any)=>t.active)||terms[0]
 const allowed=Object.keys(nav).filter(k=>admin()||({sheet:can('read'),summary:can('finance'),roster:can('roster')} as any)[k])
 if(!s.term&&admin()&&!['settings','accounts'].includes(s.page))s.page='terms'
 if(!allowed.includes(s.page))s.page=allowed[0]
 const toggle=`<button type="button" class="plain sidebar-toggle" data-do="toggleSidebar" aria-label="Toggle sidebar" aria-expanded="${!s.collapsed}" title="${s.collapsed?'Expand sidebar':'Minimize sidebar'}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></svg></button>`
 const navScroll=app.querySelector('nav')?.scrollLeft??0
 app.innerHTML=`<div class="shell${s.collapsed?' collapsed':''}"><aside>${brand}<nav>${allowed.map(k=>`<button data-do="page:${k}" class="${s.page===k?'active':''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${nav[k][1]}"/></svg>${nav[k][0]}</button>`).join('')}</nav>
 <div class="profile"><div><strong>${esc(s.user.name)}</strong><p>${esc(s.user.role)}</p></div>${btn('Sign out','logout','plain')}</div></aside>
 <section style="min-width:0"><header class="spread"><div class="row">${toggle}<strong>${esc(s.department||'Student attendance')}</strong></div><div class="row"><span id="sync" role="status"></span>${s.term?`<select id="semester" aria-label="Semester">${options(terms.map((t:any)=>[t.id,t.year+' · '+t.semester+(t.state==='open'?'':' · '+t.state)]),s.term.id)}</select>`:''}</div></header>
 <div id="view" class="content${s.page==='sheet'?' sheet-page':''}"></div></section></div>`
 const navEl=app.querySelector<HTMLElement>('nav')
 if(navEl){
  navEl.scrollLeft=navScroll
  navEl.querySelector('button.active')?.scrollIntoView({inline:'nearest',block:'nearest'})
 }
 renderPending()
 if(s.term)el<HTMLSelectElement>('#semester').onchange=e=>{s.term=terms.find((t:any)=>t.id===(e.target as HTMLSelectElement).value);refresh()}
 const view=el('#view')
 if(!s.term&&!['accounts','settings','terms'].includes(s.page)){view.innerHTML=empty('No semester yet','Ask an administrator to open a semester.');return}
 if(!pages[s.page]){view.innerHTML=empty('No access','Ask an administrator to review your permissions.');return}
 try{await pages[s.page](view)}catch(e){view.innerHTML=empty('Could not load this view',String(e),btn('Retry','refresh'))}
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
