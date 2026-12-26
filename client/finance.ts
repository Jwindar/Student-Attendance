import {actions,api,btn,check,el,empty,esc,field,form,load,modal,money,select,show,stamp,table,title,studentLabel} from './ui'
import {state as s,admin,can,groupName,pages,saved,visible,groups} from './state'
import {termFields} from './admin'
import {report} from './download'

const base=()=>'/terms/'+s.term.id
const columns=['opening','charges','adjustments','paid','transferred','credit','due']
const amounts=(p:any)=>columns.map(k=>money(p[k]))
let filter=''
pages.summary=v=>{
 const scope=s.user.groups.length&&s.user.groups.length<groups.length?visible():[['','Department'],...groups]
 if(!scope.some((g:string[])=>g[0]===filter))filter=scope[0][0]
 const query=filter?'?group='+filter:''
 let rows:any[]=[]
 const pay=can('pay')&&s.term.state==='open'
 actions.summaryGroup=g=>{filter=g;return s.render()}
 const done=load(base()+'/summary'+query,data=>{
  rows=data.rows
  const {totals,groups:subtotals}=data
  const groupRows=Array.isArray(subtotals)?subtotals:Object.entries(subtotals||{}).map(([group,d])=>({group,...d as any}))
  v.innerHTML=title('Semester summary','Payments and balances in Philippine pesos',
  can('export')?btn('Export report','report'):'')+
  '<div class="cards">'+[['Current fines',totals.charges+totals.adjustments],['Collected this term',totals.collected],['Still due',totals.due]].map(([label,val])=>'<div class="card"><p>'+esc(label)+'</p><strong class="big">'+money(val)+'</strong></div>').join('')+'</div>'+
  '<div class="tabs">'+scope.map(([g,label]:string[])=>btn(label,'summaryGroup:'+g,g===filter?'active':'')).join('')+'</div>'+
  '<input id="balanceSearch" type="search" autocomplete="off" aria-label="Search student balances" placeholder="Search student balances">'+
  (rows.length?table(['Student','Group','Opening','Fines','Adjustments','Paid','Transferred','Credit','Due',''],rows.map((p:any)=>[esc(studentLabel(p)),esc(groupName(p.group))+(p.summaryOnly?' · Summary only':''),...amounts(p),btn('Ledger','ledger:'+p.id)+(pay&&p.due>0?btn('Record','payment:'+p.id,'primary'):'')])):empty('No balances to show','Add students to the roster to start this semester.'))+
  '<h2>Group totals</h2>'+table(['Group','Opening','Fines','Adjustments','Paid','Transferred','Credit','Due'],[...groupRows.map((p:any)=>[esc(groupName(p.group)),...amounts(p)]),['Total',...amounts(totals)]])
  el<HTMLInputElement>('#balanceSearch',v).oninput=e=>{
  const q=(e.target as HTMLInputElement).value.trim().toLowerCase()
  if(rows.length)v.querySelectorAll<HTMLTableRowElement>('table:first-of-type tbody tr').forEach(tr=>{
   if(tr.closest('table')===v.querySelector('table'))tr.hidden=!tr.cells[0].textContent?.toLowerCase().includes(q)
  })
  }
 },()=>v.isConnected)
 actions.payment=async id=>{
 const path=base()+'/people/'+id+'/receipts'
 const {version,due,credit}=await api(path)
 const collectedAt=new Date().toISOString()
 const p=rows.find((p:any)=>p.id===id)
 if(due!==p.due||credit!==p.credit){await s.render();throw Error('Balance changed. Review the updated summary.')}
 const key=crypto.randomUUID()
 form('Record payment','<p>'+esc(studentLabel(p))+' · '+money(p.due)+' due</p>'+field('amount','Amount in pesos',p.due/100,'number','min="0.01" step="0.01" max="'+p.due/100+'" required')+field('reference','Receipt reference'),'Record payment',async d=>{
 await api(path,{version,amount:Math.round(+d.amount*100),reference:d.reference,collectedAt},'POST',key)
 await saved('Payment recorded')
 })
 }
 actions.ledger=async id=>{
 const p=rows.find((p:any)=>p.id===id)
 const {receipts,version,due,credit}=await api(base()+'/people/'+id+'/receipts')
 show('Payment ledger','<p>'+esc(studentLabel(p))+' · '+money(due)+' due · '+money(credit)+' credit for review</p>'+table(['Date','Receipt','Collector','Amount',''],receipts.map((r:any)=>[esc(stamp(r.collectedAt)),esc(r.reference),esc(r.collector),money(r.amount),r.reversed?'Reversed':pay?btn('Reverse','reverse:'+r.id,'danger'):''])),true)
 actions.reverse=id=>{
 const key=crypto.randomUUID()
 form('Reverse payment',field('reason','Correction reason'),'Confirm reversal',async d=>{
 await api('/receipts/'+id+'/reverse',{...d,version},'POST',key);await saved('Reversal recorded')
 })
 }
 }
 actions.report=()=>form('Export report',select('report','Report',[['summary','Summary'],['attendance','Attendance']])+select('attendanceGroup','Group for attendance reports',visible(),filter||s.group)+select('format','File type',[['xlsx','Excel spreadsheet'],['pdf','Print / Save as PDF']]),'Prepare report',async d=>{
 const group=d.report==='attendance'?d.attendanceGroup:filter
 const query=new URLSearchParams({limit:'500',format:d.format,report:d.report,...(group?{group}:{})})
 const output:(string|number)[][]=[]
 let offset=0
 do{
  query.set('offset',String(offset))
  const result=await api(base()+'/export?'+query)
  query.set('revision',result.revision)
  output.push(...result.rows.slice(offset?1:0))
  if(result.next==null)break
  if(result.next<=offset)throw Error('Could not complete the report. Please retry.')
  offset=result.next
 }while(true)
 report('Rollbook '+s.term.year+' '+s.term.semester+' '+d.report+(group?' '+groupName(group):''),output,d.format)
 modal.close()
 })
 return done
}
actions.rollover=()=>form('Copy a semester',select('source','Copy from an open semester',s.terms.filter((t:any)=>t.state==='open').map((t:any)=>[t.id,t.year+' · '+t.semester]),s.term.id)+termFields()+check('copy','Copy previous roster',true)+check('promote','Promote years 1–3 and review fourth years')+check('retainOfficers','Retain officers',true)+check('carry','Carry forward unpaid obligations')+check('includeGraduates','Include debts for people outside the new roster'),'Review semester',async d=>{
 if(!d.source)throw Error('Open a source semester before copying.')
 if(d.promote&&!d.copy)throw Error('Select Copy previous roster to promote year levels.')
 const path='/terms/'+d.source+'/rollover/'
 const data={year:d.year,semester:d.semester,active:!!d.active,copy:!!d.copy,promote:!!d.promote,retainOfficers:!!d.retainOfficers,carry:!!d.carry,includeGraduates:!!d.includeGraduates}
 let graduates:string[]|undefined
 const preview=async(debtors?:string[])=>{
 const x=await api(path+'preview',{...data,graduates,debtors})
 const fourth:any[]=x.fourthYears||[]
 const chooseGraduates=()=>{
  form('Review fourth years','<p>Check only students who graduated. Everyone else stays in Fourth Year'+(data.retainOfficers?' or Officers':'')+'. You can review unpaid balances in the next step.</p>'+
  table(['Graduated','Student','Student ID','If continuing'],fourth.map(p=>[check('grad_'+p.id,'',graduates?.includes(p.id)??p.graduate),esc(p.name),esc(p.number),p.officer&&data.retainOfficers?'Officers':'Fourth Year']))+
  '<p id="gradNote" role="status"></p>','Review roster and balances',async values=>{
   graduates=fourth.filter(p=>values['grad_'+p.id]).map(p=>p.id)
   await preview()
  },true)
  const boxes=Array.from(modal.querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
  const update=()=>{
   const count=boxes.filter(b=>b.checked).length
   el('#gradNote',modal).textContent=(fourth.length-count)+' continuing · '+count+' graduating'
  }
  boxes.forEach((box,i)=>{box.setAttribute('aria-label','Graduated · '+fourth[i].name+' · '+fourth[i].number);box.onchange=update})
  update()
 }
 if(data.copy&&data.promote&&fourth.length&&graduates===undefined)return chooseGraduates()
 actions.graduation=chooseGraduates
 const list:any[]=x.debtors||[]
 const choices=list.length?table(['Carry','Student','Placement','Amount'],list.map(p=>[check('debtor_'+p.id,'',p.selected),esc(studentLabel(p)),p.graduate?'Summary only':'Roster',money(p.balance)])):''
 form('Review new semester',(fourth.length&&data.promote?btn('Review fourth years','graduation'):'')+'<p>'+esc(x.people)+' students · '+esc(x.graduates)+' graduating · '+money(x.balance)+' carried forward</p><p>'+esc(x.excludedCount)+' people with unpaid balances staying in the original semester · '+money(x.excludedBalance)+'</p><p>Events, checks, receipts and public links stay in the original semester.</p>'+choices+'<p id="debtNote"></p>','Create semester',async values=>{
 if(list.some(p=>!!values['debtor_'+p.id]!==!!p.selected)){
  await preview(list.filter(p=>values['debtor_'+p.id]).map(p=>p.id))
  return
 }
 const term=await api(path+'confirm',{token:x.token});s.term={id:term.id};await saved('Semester created')
 },true)
 const inputs=Array.from(modal.querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
 inputs.forEach((box,i)=>{
  box.setAttribute('aria-label','Carry balance for '+studentLabel(list[i]))
  box.onchange=()=>{
   const changed=inputs.some((b,n)=>b.checked!==!!list[n].selected)
   el('button[type=submit]',modal).textContent=changed?'Review changes':'Create semester'
   el('#debtNote',modal).textContent=changed?'Selected balance '+money(inputs.reduce((sum,b,n)=>sum+(b.checked?list[n].balance:0),0)):'' 
  }
 })
 }
 await preview()
})
