import './style.css'
export const el=<T extends HTMLElement=HTMLElement>(selector:string, parent:ParentNode=document)=>parent.querySelector<T>(selector)!
export const app=el('#app'), modal=el<HTMLDialogElement>('#modal')
export const esc=(x:unknown)=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")
export const studentLabel=(p:{name:string,number?:string})=>p.number?p.name+' · '+p.number:p.name
export const money=(v:number)=>'₱'+Number((v||0)/100).toLocaleString('en-PH',{maximumFractionDigits:2})
export const stamp=(s:string|number)=>new Date(s).toLocaleString('en-PH',{dateStyle:'medium',timeStyle:'short'})
export const brand='<div class="brand"><img src="/mark.svg" alt=""> Rollbook</div>'
export const title=(name:string,desc='',actions='')=>`<div class="spread"><div><h1>${esc(name)}</h1><p>${esc(desc)}</p></div><div class="row">${actions}</div></div>`
export const btn=(text:string,action:string,style='',args='')=>`<button type="button" class="${style}" data-do="${esc(action)}" ${args}>${esc(text)}</button>`
export const field=(name:string,label:string,value:any='',type='text',args='required')=>`<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${/\bautocomplete=/i.test(args)?'':'autocomplete="off" '}${args}></label>`
export const check=(name:string,label:string,chosen=false)=>`<label><input name="${name}" type="checkbox" ${chosen?'checked':''}> ${esc(label)}</label>`
export const options=(values:(string|string[])[],selected='')=>values.map(x=>{let [v,label]=typeof x==='string'?[x,x]:x;return `<option value="${esc(v)}" ${v===selected?'selected':''}>${esc(label)}</option>`}).join('')
export const select=(name:string,label:string,values:(string|string[])[],selected='')=>`<label>${esc(label)}<select name="${name}">${options(values,selected)}</select></label>`
export const empty=(caption:string,detail:string,action='')=>`<div class="empty card"><h2>${esc(caption)}</h2><p>${esc(detail)}</p>${action}</div>`
export const table=(headers:string[],rows:string[][])=>`<div class="sheet"><table><thead><tr>${headers.map(h=>'<th>'+esc(h)+'</th>').join('')}</tr></thead><tbody>${rows.map(row=>'<tr>'+row.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`
export const submit=(text:string)=>`<div class="error" role="alert"></div><button class="primary" type="submit">${esc(text)}</button>`
export const shell=(content:string)=>`<div class="gate"><section class="cover">${brand}<h1>Every class,<br>accounted for.</h1><p>Attendance, events and collections in one department record.</p></section><section class="access"><div>${content}</div></section></div>`
export const actions:Record<string,(id:string,target:HTMLElement)=>unknown>={close:()=>modal.close()}
export function show(heading:string,body:string,wide=false){
 modal.className=wide?'wide':''
 modal.innerHTML=`<div class="spread"><h2>${esc(heading)}</h2>${btn('✕','close','plain','aria-label="Close"')}</div>${body}<div id="dialogError" class="error" role="alert"></div>`
 if(!modal.open)modal.showModal()
 modal.scrollTop=0
}
export function form(heading:string,body:string,label:string,onSubmit:(v:Record<string,string>,f:HTMLFormElement)=>unknown,wide=false){
 show(heading,'<form autocomplete="off">'+body+submit(label)+'</form>',wide)
 bind(el('form',modal),onSubmit)
}
export function bind(f:HTMLFormElement,cb:(v:Record<string,string>,f:HTMLFormElement)=>unknown){
 f.onsubmit=async e=>{
  e.preventDefault()
  const button=el<HTMLButtonElement>('[type=submit]',f)
  if(button.disabled)return
  button.disabled=true
  el('.error',f).textContent=''
  try{await cb(Object.fromEntries(new FormData(f)) as Record<string,string>,f)}
  catch(err){if(f.isConnected&&(!modal.contains(f)||modal.open))el('.error',f).textContent=message(err);else warn(err)}
  finally{button.disabled=false}
 }
}
export const message=(err:unknown)=>err instanceof Error?err.message:String(err)
let timer:number
export function notify(msg:string){
 clearTimeout(timer)
 el('#notice').textContent=msg
 timer=window.setTimeout(()=>el('#notice').textContent='',4800)
}
export function warn(err:unknown){
 if(modal.open)el('#dialogError',modal).textContent=message(err)
 else notify(message(err))
}
document.addEventListener('click',async e=>{
 const target=(e.target as HTMLElement).closest<HTMLElement>('[data-do]')
 if(!target)return
 const [action,id='']=target.dataset.do!.split(':')
 try{await actions[action](id,target)}catch(err){warn(err)}
})
export const cache=new Map<string,any>()
export const clearCache=()=>{cache.clear()}
export async function api(path:string,data?:unknown,method=data===undefined?'GET':'POST',key=crypto.randomUUID() as string):Promise<any>{
 const response=await fetch('/api/v1'+path,{method,headers:{'Content-Type':'application/json','Idempotency-Key':key},body:data===undefined?undefined:JSON.stringify(data),cache:'no-store'})
 const result=await response.json().catch(()=>null)
 if(!response.ok)throw Object.assign(new Error(result?.error?.message||result?.error||result?.message||'Request failed ('+response.status+')'),{status:response.status})
 if(method!=='GET')clearCache()
 return result
}
export async function load(path:string,draw:(data:any)=>void,alive:()=>boolean){
 if(cache.has(path)){
  const prev=cache.get(path)
  const snap=JSON.stringify(prev)
  draw(prev)
  api(path).then(fresh=>{
   cache.set(path,fresh)
   if(alive()&&!modal.open&&JSON.stringify(fresh)!==snap)draw(fresh)
  }).catch(()=>{})
  return
 }
 const fresh=await api(path)
 cache.set(path,fresh)
 if(alive())draw(fresh)
}
