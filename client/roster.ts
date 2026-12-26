import {actions,api,btn,el,empty,esc,field,form,load,modal,select,table,title} from './ui'
import {state as s,admin,visible,groups,pages,saved} from './state'
export function tabs(){
 if(!visible().some(([g])=>s.group===g))s.group=visible()[0]?.[0]
 return '<div class="tabs">'+visible().map(([g,label])=>btn(label,'group:'+g,s.group===g?'active':'')).join('')+'</div>'
}
actions.group=g=>{s.group=g;return s.render()}
const path=()=>'/terms/'+s.term.id+'/roster'
let members:any[]=[]
pages.roster=v=>{
 const bar=tabs()
 const editable=s.term.state==='open'
 return load(path()+'?group='+s.group,data=>{
  members=data.members
  v.innerHTML=title('Roster',members.length+' people in this group',editable?btn('Paste list','paste')+btn('＋ Add student','add','primary'):'')+bar+
  (members.length?'<input id="find" type="search" autocomplete="off" placeholder="Search by name or ID" aria-label="Find student">'+table(['Student','ID number','Academic year',''],members.map(p=>[esc(p.name),esc(p.number),esc(p.year),editable?(admin()?'<div class="row">'+btn('Edit','editMember:'+p.id)+btn('Remove','removeMember:'+p.id,'danger')+'</div>':btn('Reassign','move:'+p.id)):''])):empty('Empty roster','Students added to this group will appear on its attendance sheet.'))
  const input=el<HTMLInputElement>('#find')
  if(input)input.oninput=()=>v.querySelectorAll('tbody tr').forEach((row:any)=>row.hidden=!row.textContent.toLowerCase().includes(input.value.toLowerCase()))
 },()=>v.isConnected)
}
const year=(y='1')=>select('year','Academic year level',groups.slice(0,4),y)
actions.move=id=>{
 const member=members.find(p=>p.id===id)
 form('Reassign '+member.name,select('group','Roster',visible(),s.group)+year(String(member.year)),'Save membership',async d=>{
 await api(path()+'/'+id,{group:d.group,year:d.group==='officers'?d.year:d.group,version:member.version},'PATCH')
 await saved()
 })
}
actions.editMember=id=>{
 const member=members.find(p=>p.id===id)
 if(!member)return
 form('Edit '+member.name,
  field('number','ID number',member.number)+
  field('surname','Surname',member.surname)+
  field('given','Given names',member.given)+
  field('middle','Middle initial',member.middle,'text','')+
  select('group','Roster',visible(),s.group)+
  '<div id="yearWrap">'+year(String(member.year))+'</div>',
  'Save changes',async d=>{
   await api(path()+'/'+id,{
    number:d.number,surname:d.surname,given:d.given,middle:d.middle,
    group:d.group,year:d.group==='officers'?d.year:d.group,version:member.version
   },'PATCH')
   await saved('Student updated')
  })
 const groupSelect=el<HTMLSelectElement>('[name=group]',modal)
 const yearWrap=el('#yearWrap',modal)
 const sync=()=>{yearWrap.hidden=groupSelect.value!=='officers'}
 groupSelect.onchange=sync
 sync()
}
actions.removeMember=id=>{
 const member=members.find(p=>p.id===id)
 if(!member)return
 form('Remove '+member.name,
  `<p><strong>${esc(member.name)}</strong> · ${esc(member.number)}</p><p>Removes this student from the current semester's roster, along with any attendance marks and lookup code for this semester. Students with posted fines or payment receipts cannot be removed.</p>`+field('reason','Reason'),
  'Remove student',async d=>{
   await api(path()+'/'+id,{version:member.version,reason:d.reason},'DELETE')
   await saved('Student removed')
  })
}
actions.add=()=>entry(false)
actions.paste=()=>entry(true)
function entry(bulk:boolean){
 form(bulk?'Paste roster':'Add student',(s.group==='officers'?year():'')+
 (bulk?'<label>Paste tab-separated rows from a spreadsheet<textarea required name="text" autocomplete="off" rows="7" placeholder="ID number    Surname    Given names    M.I."></textarea></label><p>One person per row. Omit the header. The middle initial is optional.</p>':field('number','ID number')+field('surname','Surname')+field('given','Given names')+field('middle','Middle initial','','text','')),'Review',async d=>{
 const text=bulk?d.text:[d.number,d.surname,d.given,d.middle].join('\t')
 const result=await api(path()+'/preview',{text,year:d.year||s.group,group:s.group})
 form('Review roster',table(['ID','Surname','Given names','Initial'],text.trim().split(/\r?\n/).map(line=>line.split('\t').map(esc)))+'<p>'+esc((result.errors||[]).map((e:any)=>e.message||(e.error?("Line "+e.line+": "+e.error):e)).join(' · '))+'</p>', 'Confirm addition',async()=>{
 await api(path()+'/confirm',{token:result.token})
 await saved('Roster updated')
 },true)
 if(!result.token)el<HTMLButtonElement>('[type=submit]',modal).disabled=true
 },bulk)
}