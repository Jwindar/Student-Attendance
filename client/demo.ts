import {actions,app,brand,btn,el,options,title} from './ui'
import {groups} from './state'
import {grid} from './sheet'

export function demo(){
 const kinds=['AM_IN','AM_OUT','PM_IN','PM_OUT']
 const names=['Aster, Lea','Birch, Luis','Cedar, Gio','Elm, Eva','Fern, Kai','Maple, Ada','Pine, Lex','Willow, Lia']
 const values=new Map<string,boolean>()
 let group='1',session='both',uniform=true
 function draw(){
 const kindsOn=kinds.filter(k=>session==='both'||k.startsWith(session))
 if(uniform)kindsOn.push('UNIFORM')
 const checks=kindsOn.map(kind=>({id:kind,kind}))
 const fee=group==='officers'?50:25
 const rows=names.map((name,i)=>{
 const cells:Record<string,unknown>={}
 let fines=0
 for(const k of kindsOn){
 const checked=values.get(group+i+k)??((i+kinds.indexOf(k)+8)%5!==0)
 if(!checked)fines+=100*(k==='UNIFORM'?100:fee)
 cells[k]={value:checked?'checked':'unchecked'}
 }
 return {name,cells,fines}
 })
 const sheet={days:[{date:'2026-07-13',title:'General Assembly',checkpoints:checks,state:'open'}],rows}
 app.innerHTML='<header class="spread">'+brand+'<div class="row"><span class="tag">Practice sheet</span>'+btn('Reset demo','retry')+'</div></header><div class="content">'+
 title('Try attendance','Fictional records only. Changes disappear on refresh.')+
 '<div class="tabs">'+groups.map(([g,l])=>btn(l,'demoGroup:'+g,group===g?'active':'')).join('')+'</div>'+
 '<div class="spread"><div class="row"><select id="schedule" aria-label="Schedule">'+options([['both','Full day'],['AM','AM only'],['PM','PM only']],session)+'</select><label><input type="checkbox" id="uniform" '+(uniform?'checked':'')+'> Uniform</label></div><small>₱'+fee+' per missed check'+(uniform?' · ₱100 for uniform':'')+'</small></div>'+
 grid(sheet,true)+'<p>Try checking boxes to see estimated fines. In a live semester the administrator reviews and finalizes charges before they are posted.</p></div>'
 actions.demoGroup=g=>{group=g;draw()}
 el<HTMLSelectElement>('#schedule').onchange=e=>{session=(e.target as HTMLSelectElement).value;draw()}
 el<HTMLInputElement>('#uniform').onchange=()=>{uniform=!uniform;draw()}
 el('.grid').onchange=e=>{
 const input=e.target as HTMLInputElement
 const cell=input.closest('td')!.dataset.cell!,row=input.closest('tr')!.dataset.row!
 values.set(group+row+cell,input.checked)
 draw()
 el('[data-row="'+row+'"] [data-cell="'+cell+'"] input').focus({preventScroll:true})
 }
 }
 draw()
}