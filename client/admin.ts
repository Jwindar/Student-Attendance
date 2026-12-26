import {actions,api,btn,check,el,empty,esc,field,form,load,modal,select,table,title} from './ui'
import {state as s,groups,pages,saved} from './state'
const roles=['admin','officer','treasurer','viewer']
let accounts:any
pages.accounts=v=>load('/accounts',data=>{
 accounts=data
 v.innerHTML=title('Staff accounts','ID sign-in, roles and roster access',btn('＋ New account','account','primary'))+
 table(['Name','ID number','Role','Access',''],accounts.accounts.map((a:any)=>[esc(a.name),esc(a.login),esc(a.role),a.active?'Active':'Disabled',btn('Edit','account:'+a.id)]))
},()=>v.isConnected)
actions.account=id=>{
 const a=accounts.accounts.find((a:any)=>a.id===id)||{role:'officer',active:true,groups:[]}
 form(id?'Edit account':'New account',field('name','Full name',a.name)+field('login','ID number',a.login)+
 field('password',id?'Reset password · leave blank to keep':'Password · 15+ characters','','password','autocomplete="new-password" minlength="15" '+(id?'':'required'))+
 select('role','Role',roles,a.role)+check('active','Account enabled',a.active)+
 '<section id="scope" class="stack"><h3>Access</h3><div class="pair" id="perms"></div><h3>Assigned groups</h3><p>Select at least one group. Select every group for department access.</p><div class="pair">'+
 groups.map(([g,label])=>check('group_'+g,label,a.groups.includes(g)||!!id&&!a.groups.length)).join('')+'</div></section>',id?'Save changes':'Create account',async d=>{
 const chosen=groups.map(g=>g[0]).filter(g=>d['group_'+g])
 const data={name:d.name,login:d.login,password:d.password||undefined,active:!!d.active,role:d.role,version:a.version,
 groups:d.role==='admin'||chosen.length===groups.length?[]:chosen,
 permissions:d.role==='admin'?accounts.actions:accounts.actions.filter((p:string)=>d['perm_'+p])}
 if(data.role!=='admin'&&!chosen.length)throw Error('Choose assigned groups.')
 await api('/accounts'+(id?'/'+id:''),data,id?'PATCH':'POST');await saved()
 })
 const role=el<HTMLSelectElement>('[name=role]',modal)
 function render(perms:string[]){
 el('#scope').hidden=role.value==='admin'
 el('#perms').innerHTML=accounts.actions.map((p:string)=>check('perm_'+p,p,perms.includes(p))).join('')
 }
 role.onchange=()=>render(accounts.defaults[role.value].filter((p:string)=>!id||!accounts.defaults[a.role].includes(p)||a.permissions.includes(p)))
 render(a.permissions||accounts.defaults[role.value])
}
pages.terms=v=>{
 v.innerHTML=title('Semesters','Each term has independent attendance and collections.',btn('＋ New semester','newTerm','primary'))+
 (s.terms.length?s.terms.map((t:any)=>`<article class="card spread"><div><h2>${esc(t.year)} · ${esc(t.semester)}</h2><p>${esc(t.state)} ${t.active?' · Active semester':''}</p></div>
 <div class="row">${[...(!t.active&&t.state!=='archived'?['activate']:[]),...(t.state==='archived'?['unarchive']:t.state==='locked'?['unlock','archive']:['lock','archive'])].map(action=>btn(action[0].toUpperCase()+action.slice(1),'term:'+t.id,'','data-action="'+action+'"')).join('')}${btn('Open sheet','choose:'+t.id)}${btn('Delete','deleteTerm:'+t.id,'danger')}</div></article>`).join(''):empty('Create your first semester','Start with an empty sheet, then add your roster.'))
}
actions.choose=id=>{s.term=s.terms.find((t:any)=>t.id===id);s.page='sheet';return s.render()}
function expectedActive(){
 const current=s.terms.find((t:any)=>t.active)
 return current?{id:current.id,version:current.version}:null
}
actions.term=(id,b)=>{
 const t=s.terms.find((t:any)=>t.id===id)
 form(b.textContent+' semester',`<p>${esc(t.year)} · ${esc(t.semester)}</p>`+field('reason','Reason'), 'Confirm',async d=>{
 await api('/terms/'+id+'/state',{...d,action:b.dataset.action,version:t.version,expectedActive:expectedActive()})
 if(b.dataset.action==='activate')s.term=t
 await saved()
 })
}
actions.deleteTerm=id=>{
 const t=s.terms.find((t:any)=>t.id===id)
 if(!t)return
 form('Delete semester',`<p><strong>${esc(t.year)} · ${esc(t.semester)}</strong></p><p>Permanently deletes this semester and its roster, events, attendance, fines, receipts and share links. This cannot be undone.</p>`+field('reason','Reason'),'Delete semester',async d=>{
  await api('/terms/'+id,{version:t.version,reason:d.reason},'DELETE')
  if(s.term?.id===id)s.term=undefined
  await saved('Semester deleted')
 })
}
export function termFields(){
 const year=new Date().getFullYear()
 return field('year','Academic year',year+'-'+(year+1))+select('semester','Semester',['First Semester','Second Semester','Summer'])+check('active','Set as active semester',true)
}
actions.newTerm=()=>form('New semester',termFields()+(s.terms.length?btn('Copy a previous semester…','rollover'):'')+'<p>Public sharing starts disabled.</p>','Create empty semester',async d=>{
 const result=await api('/terms',{...d,active:!!d.active,expectedActive:expectedActive()})
 s.term={id:result.id};s.page='sheet';await saved('Semester created')
})
