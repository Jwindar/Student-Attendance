import {actions,app,brand,btn,el,options,title} from './ui'
import {groups} from './state'
import {grid} from './sheet'

export function demo(){
 const kinds=['AM_IN','AM_OUT','PM_IN','PM_OUT']
 const surnames=['Aster','Birch','Cedar','Elm','Fern','Maple','Pine','Willow']
 const given=['Lea Luis Gio Eva Kai Ada Lex Lia','Mira Theo Eli Zia Enzo Uma Rei Ana','Ira Cal Ina Paz Joel Luna Alex Sam','Ivy Kyle Gioia Gia Dan Leila Kit Ty','Remy Cara Max Mila Tess Ken Nina Cole']
 const rates={student:25,officer:50}
 const values=new Map<string,boolean>()
 let group='1',session='both',uniform=true
 function draw(){
 const kindsOn=kinds.filter(k=>session==='both'||k.startsWith(session))
 if(uniform)kindsOn.push('UNIFORM')
 const checks=kindsOn.map(kind=>({id:kind,kind}))
 const category=group==='officers'?'officer':'student'
 const fee=rates[category]
 const names=given[groups.findIndex(([g])=>g===group)].split(' ').map((n,i)=>surnames[i]+', '+n)
 const rows=names.map((name,i)=>{
 const cells:Record<string,unknown>={}
 let fines=0
 for(const k of kindsOn){
 const checked=values.get(group+i+k)??((i+kinds.indexOf(k)+8)%5!==0)
 if(!checked)fines+=Math.round(100*(k==='UNIFORM'?100:fee))
 cells[k]={value:checked?'checked':'unchecked'}
 }
 return {name,cells,fines}
 })
 const sheet={days:[{date:'2026-07-13',title:'General Assembly',checkpoints:checks,state:'open'}],rows}
 app.innerHTML='<header class="spread">'+brand+'<div class="row"><span class="tag">Practice sheet</span>'+btn('Reset demo','retry')+'<a href="/">Open app</a>'+'</div></header><div class="content">'+
 title('Try attendance','Fictional records only. Changes disappear on refresh.')+
 '<div class="tabs">'+groups.map(([g,l])=>btn(l,'demoGroup:'+g,group===g?'active':'')).join('')+'</div>'+
 '<div class="spread"><div class="row"><select id="schedule" aria-label="Schedule">'+options([['both','Full day'],['AM','AM only'],['PM','PM only']],session)+'</select><label><input type="checkbox" id="uniform" '+(uniform?'checked':'')+'> Uniform</label><label>Fee per missed check <input id="demoFee" style="width:92px" type="number" step="0.01" min="0" autocomplete="off" value="'+fee+'"></label></div><small>₱'+fee+' per missed check'+(uniform?' · ₱100 for uniform':'')+'</small></div>'+
 grid(sheet,true)+'<p>Try checking boxes to see estimated fines. In a live semester the administrator reviews and finalizes charges before they are posted.</p></div>'
 actions.demoGroup=g=>{group=g;draw()}
 el<HTMLSelectElement>('#schedule').onchange=e=>{session=(e.target as HTMLSelectElement).value;draw()}
 el<HTMLInputElement>('#uniform').onchange=()=>{uniform=!uniform;draw()}
 el<HTMLInputElement>('#demoFee').onchange=e=>{
 const input=e.target as HTMLInputElement
 if(input.value!==''&&input.validity.valid&&Number.isSafeInteger(Math.round(+input.value*100)))rates[category]=Math.round(+input.value*100)/100
 draw()
 }
 el('.grid').onchange=e=>{
 const input=e.target as HTMLInputElement
 const cell=input.closest('td')!.dataset.cell!,row=input.closest('tr')!.dataset.row!
 values.set(group+row+cell,input.checked)
 const {scrollLeft,scrollTop}=el('.sheet')
 draw()
 el('.sheet').scrollTo(scrollLeft,scrollTop)
 el('[data-row="'+row+'"] [data-cell="'+cell+'"] input').focus({preventScroll:true})
 }
 }
 draw()
}