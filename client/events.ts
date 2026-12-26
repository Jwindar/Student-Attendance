import {actions,api,btn,check,el,empty,esc,field,form,load,modal,money,select,table,title,studentLabel} from './ui'
import {groups,state as s,pages,saved} from './state'
const kinds=['AM_IN','AM_OUT','PM_IN','PM_OUT']
export const kindLabel=(k:string)=>k==='UNIFORM'?'Uniform':k==='FLAT'?'Once per day':k.replace('_',' ')
let days:any[]=[]
pages.days=v=>load('/terms/'+s.term.id+'/days',data=>{
 days=data.days
 const edit=s.term.state==='open'
 v.innerHTML=title('Events','Attendance sessions and fines for each date',edit?btn('＋ Create event','day','primary'):'')+
 (days.length?days.map(d=>`<article class="card stack"><div class="spread"><div><div class="eyebrow">${esc(d.date)}</div><h2>${esc(d.title)}</h2></div><span class="tag">${esc(d.state)}</span></div><div class="spread"><div>${esc(d.sessions.join(' + '))}${d.uniform?' · Uniform':''} · ${d.mode==='flat'?'Once per day':'Per check'}</div><div class="row">${edit?(d.state==='finalized'?btn('Reopen','reopen:'+d.id):btn('Edit','day:'+d.id)+btn('Eligibility','eligible:'+d.id)+btn('Import CSV','csv:'+d.id)+btn('Review fines','finalize:'+d.id,'primary'))+btn('Delete','deleteDay:'+d.id,'danger'):''}</div></div></article>`).join(''):empty('No events yet','Create an event to add its checkboxes to the attendance sheet.'))
},()=>v.isConnected)
actions.reopen=id=>form('Reopen attendance','<p>Reopened events stay hidden from fines and sharing until you finalize again.</p>'+field('reason','Reason'),'Reopen',async d=>{
 await api('/days/'+id+'/reopen',{...d,version:days.find(day=>day.id===id).version});await saved()
})
actions.deleteDay=id=>{
 const d=days.find(day=>day.id===id)
 if(!d)return
 form('Delete event',`<p><strong>${esc(d.title)}</strong> · ${esc(d.date)}</p><p>Permanently deletes this event, its attendance marks, and any unpaid fines. Events with payment receipts or carried-over balances cannot be deleted.</p>`+field('reason','Reason'),'Delete event',async v=>{
  await api('/days/'+id,{version:d.version,reason:v.reason},'DELETE')
  await saved('Event deleted')
 })
}
actions.day=async id=>{
 const defaults=id?null:await api('/settings')
 const d=days.find(day=>day.id===id)||{rates:defaults?.rates,sessions:['AM','PM'],groups:groups.map(g=>g[0]),mode:'check'}
 const prices=[...kinds,'FLAT','UNIFORM']
 const schedule=(v:Record<string,string>)=>id
  ? {date:d.date,groups:d.groups,sessions:d.sessions,uniform:d.uniform}
  : {date:v.date,groups:groups.filter(([g])=>v['g'+g]).map(g=>g[0]),sessions:['AM','PM'].filter(k=>v[k]),uniform:!!v.uniform}
 form(id?'Edit event':'Create event',
 (id?'<p>The date, groups and checks are fixed once attendance opens. You can still change the event name and fines.</p>':'')+
 '<div class="pair">'+field('title','Event name',d.title)+field('date','Date',d.date,'date')+'</div>'+
 '<h3>Required groups</h3><div class="row">'+groups.map(([g,label])=>check('g'+g,label,d.groups.includes(g))).join('')+'</div>'+
 '<h3>Sessions</h3><div class="row">'+['AM','PM'].map(k=>check(k,k,d.sessions.includes(k))).join('')+check('uniform','Uniform',d.uniform)+'</div>'+
 select('mode','Attendance fines',[['check','Per missed check'],['flat','Once per event day']],d.mode)+
 '<div class="sheet"><table><thead><tr><th>Required check</th><th>Student (₱)</th><th>Officer (₱)</th></tr></thead><tbody>'+
 prices.map(k=>'<tr id="row'+k+'"><td>'+kindLabel(k)+'</td>'+['student','officer'].map(role=>'<td><input style="width:100px" aria-label="'+role+' '+kindLabel(k)+'" type="number" step="0.01" min="0" required autocomplete="off" name="'+role+k+'" value="'+((d.rates?.[role]?.[k]??(k==='UNIFORM'?10000:role==='officer'?5000:2500))/100)+'"></td>').join('')+'</tr>').join('')+
 '</tbody><tfoot><tr><td>Maximum</td><td id="student"></td><td id="officer"></td></tr></tfoot></table></div>', 'Save event',async v=>{
 const data={title:v.title,...schedule(v),mode:v.mode,rates:rates(v),version:d.version}
 if(!data.sessions.length||!data.groups.length)throw Error('Choose at least one group and one session.')
 await api(id?'/days/'+id:'/terms/'+s.term.id+'/days',data,id?'PATCH':'POST')
 await saved('Event saved')
 },true)
 const f=el<HTMLFormElement>('form',modal)
 if(id)f.querySelectorAll<HTMLInputElement>('input[type=date],input[type=checkbox]').forEach(input=>input.disabled=true)
 function rates(v:Record<string,string>){
 const {sessions,uniform}=schedule(v)
 return Object.fromEntries(['student','officer'].map(role=>{
 let total=0
 const values=Object.fromEntries(prices.map(k=>{
 const show=k==='UNIFORM'?uniform:k==='FLAT'?v.mode==='flat':v.mode==='check'&&sessions.includes(k.slice(0,2))
 el('#row'+k).hidden=!show
 const amount=Math.round(Number(v[role+k])*100)
 if(show)total+=amount
 return [k,amount]
 }))
 el('#'+role).textContent=money(total)
 return [role,values]
 }))
 }
 const calculate=()=>rates(Object.fromEntries(new FormData(f)) as Record<string,string>)
 f.oninput=calculate;calculate()
}
pages.settings=v=>load('/settings',settings=>{
 v.innerHTML=title('General settings','Import windows apply to new event dates.')+
 '<article class="card stack"><h2>'+esc(settings.department)+'</h2><p>'+esc(settings.zone)+'</p>'+
 table(['Check','Start · inclusive','End · exclusive'],kinds.map(k=>[kindLabel(k),...(settings.windows?.[k]||['—','—']).map(esc)]))+
 '<div>'+btn('Edit settings','editSettings','primary')+'</div></article>'+btn('Backup and recovery','backup')
 actions.editSettings=()=>form('General settings',field('department','Department',settings.department)+field('zone','Time zone',settings.zone||'Asia/Manila')+'<h3>CSV windows</h3><p>Leave all blank for manual attendance only.</p>'+
 kinds.map(k=>'<div class="pair">'+field(k+'0',kindLabel(k)+' · start',settings.windows?.[k]?.[0],'time','')+field(k+'1','End',settings.windows?.[k]?.[1],'time','')+'</div>').join('')+'<h3>Default fine amounts in pesos</h3>'+[...kinds,'UNIFORM','FLAT'].map(k=>'<div class="pair">'+['student','officer'].map(role=>field(role+k,kindLabel(k)+' · '+role,(settings.rates?.[role]?.[k]??(k==='UNIFORM'?10000:role==='officer'?5000:2500))/100,'number','min="0" step="0.01" required')).join('')+'</div>').join(''),'Save settings',async d=>{
 await api('/settings',{department:d.department,zone:d.zone,version:settings.version,rates:Object.fromEntries(['student','officer'].map(role=>[role,Object.fromEntries([...kinds,'UNIFORM','FLAT'].map(k=>[k,Math.round(100*Number(d[role+k]))]))])),windows:Object.fromEntries(kinds.filter(k=>d[k+'0']||d[k+'1']).map(k=>[k,[d[k+'0'],d[k+'1']]]))},'PUT')
 s.department=d.department;await saved()
 })
},()=>v.isConnected)
actions.eligible=async id=>{
 const members=(await api('/terms/'+s.term.id+'/roster')).members
 if(!members.length)throw Error('This semester has no students.')
 const path='/days/'+id+'/eligibility/'
 form('Correct attendance eligibility',select('person','Student',members.map((p:any)=>[p.id,studentLabel(p)]))+select('action','Change',[['include','Include this student'],['exclude','Exclude this student']])+field('reason','Reason'),'Review',async v=>{
 const change=await api(path+'preview',{person:v.person,eligible:v.action==='include',reason:v.reason,version:days.find(d=>d.id===id).version})
 form('Review eligibility','<p>Group '+esc(change.group)+' · Maximum potential charge '+money(change.maximum)+'</p><p>Exact changes will be reviewed at finalization.</p>','Confirm',async()=>{
 await api(path+'confirm',{token:change.token});await saved('Eligibility updated')
 })
 })
}
