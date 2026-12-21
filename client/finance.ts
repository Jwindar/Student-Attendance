import {actions,api,btn,check,el,empty,esc,field,form,modal,money,select,show,stamp,table,title} from './ui'
import {state as s,admin,can,pages,saved,visible,groups} from './state'
import {termFields} from './admin'
import {report} from './download'

const base=()=>'/terms/'+s.term.id
const groupName=(key:string)=>groups.find(g=>g[0]===key)?.[1]||key
const columns=['opening','charges','adjustments','paid','credit','due']
const amounts=(p:any)=>columns.map(k=>money(p[k]))
let filter=''
pages.summary=async v=>{
 const scope=s.user.groups.length?visible():[['','Department'],...groups]
 if(!scope.some((g:string[])=>g[0]===filter))filter=scope[0][0]
 const query=filter?'?group='+filter:''
 const {rows,totals,groups:subtotals}=await api(base()+'/summary'+query)
 const pay=can('pay')&&s.term.state==='open'
 const groupRows=Array.isArray(subtotals)?subtotals:Object.entries(subtotals||{}).map(([group,data])=>({group,...data as any}))
 v.innerHTML=title('Semester summary','Payments and balances in Philippine pesos',
 can('export')?btn('Export report','report'):'')+
 '<div class="cards">'+[['Current fines',totals.charges],['Collected this term',totals.collected],['Still due',totals.due]].map(([label,val])=>'<div class="card"><p>'+esc(label)+'</p><strong class="big">'+money(val)+'</strong></div>').join('')+'</div>'+
 '<div class="spread"><div class="tabs">'+scope.map(([g,label]:string[])=>btn(label,'summaryGroup:'+g,g===filter?'active':'')).join('')+'</div>'+
 (rows.length?table(['Student','Group','Opening','Fines','Adjustments','Paid','Credit','Due',''],rows.map((p:any)=>[esc(p.name),esc(groupName(p.group)),...amounts(p),btn('Ledger','ledger:'+p.id)+(pay&&p.due>0?btn('Record','payment:'+p.id,'primary'):'')])):empty('No balances to show','Add students to the roster to start this semester.'))+
 '<h2>Group totals</h2>'+table(['Group','Opening','Fines','Adjustments','Paid','Credit','Due'],[...groupRows.map((p:any)=>[esc(groupName(p.group)),...amounts(p)]),['Total',...amounts(totals)]])
 actions.summaryGroup=g=>{filter=g;return s.render()}
 actions.payment=async id=>{
 const path=base()+'/people/'+id+'/receipts'
 const {version,due,credit}=await api(path)
 const collectedAt=new Date().toISOString()
 const p=rows.find((p:any)=>p.id===id)
 if(due!==p.due||credit!==p.credit){await s.render();throw Error('Balance changed. Review the updated summary.')}
 const key=crypto.randomUUID()
 form('Record payment','<p>'+esc(p.name)+' · '+money(p.due)+' due</p>'+field('amount','Amount in pesos',p.due/100,'number','min="0.01" step="0.01" max="'+p.due/100+'" required')+field('reference','Receipt reference'),'Record payment',async d=>{
 await api(path,{version,amount:Math.round(+d.amount*100),reference:d.reference,collectedAt},'POST',key)
 await saved('Payment recorded')
 })
 }
 actions.ledger=async id=>{
 const p=rows.find((p:any)=>p.id===id)
 const {receipts,version,due,credit}=await api(base()+'/people/'+id+'/receipts')
 show('Payment ledger','<p>'+esc(p.name)+' · '+money(due)+' due · '+money(credit)+' credit for review</p>'+table(['Date','Receipt','Collector','Amount',''],receipts.map((r:any)=>[esc(stamp(r.collectedAt)),esc(r.reference),esc(r.collector),money(r.amount),r.reversed?'Reversed':pay?btn('Reverse','reverse:'+r.id,'danger'):''])),true)
 actions.reverse=id=>{
 const key=crypto.randomUUID()
 form('Reverse payment',field('reason','Correction reason'),'Confirm reversal',async d=>{
 await api('/receipts/'+id+'/reverse',{...d,version},'POST',key);await saved('Reversal recorded')
 })
 }
 }
 actions.report=()=>form('Export report',select('report','Report',[['summary','Summary'],['attendance','Attendance']])+select('format','File type',[['xlsx','Excel spreadsheet'],['pdf','Print / Save as PDF']]),'Prepare report',async d=>{
 const result=await api(base()+'/export?'+new URLSearchParams({...d,...(filter?{group:filter}:{})}))
 report('Rollbook '+s.term.year+' '+s.term.semester+' '+d.report,result.rows,d.format)
 modal.close()
 })
}
actions.rollover=()=>form('Copy a semester',select('source','Copy from',s.terms.map((t:any)=>[t.id,t.year+' · '+t.semester]),s.term.id)+termFields()+check('copy','Copy previous roster',true)+check('promote','Promote year levels')+check('retainOfficers','Retain officers',true)+check('carry','Carry forward unpaid obligations')+check('includeGraduates','Include debts for people outside the new roster'),'Review semester',async d=>{
 const path='/terms/'+d.source+'/rollover/'
 const x=await api(path+'preview',{year:d.year,semester:d.semester,active:!!d.active,copy:!!d.copy,promote:!!d.promote,retainOfficers:!!d.retainOfficers,carry:!!d.carry,includeGraduates:!!d.includeGraduates})
 form('Review new semester','<p>'+esc(x.people)+' students · '+esc(x.graduates)+' graduating · '+money(x.balance)+' carried forward</p><p>Events, checks, receipts and public links stay in the original semester.</p>','Create semester',async()=>{
 const term=await api(path+'confirm',{token:x.token});s.term={id:term.id};await saved('Semester created')
 })
})
