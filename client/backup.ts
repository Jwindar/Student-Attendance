import {actions,api,btn,el,field,form,notify,show} from './ui'
import {download} from './download'
import {zipSync,strToU8} from 'fflate'

const text=new TextEncoder()
export async function encrypt(data:Uint8Array,passphrase:string){
 const salt=crypto.getRandomValues(new Uint8Array(16))
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const raw=await crypto.subtle.importKey('raw',text.encode(passphrase),'PBKDF2',false,['deriveKey'])
 const key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:600000,salt},raw,
 {name:'AES-GCM',length:256},false,['encrypt'])
 const box=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new Uint8Array(data))
 return new Blob([text.encode('ROLLBOOK1'),salt,iv,box],{type:'application/octet-stream'})
}
actions.backup=()=>{
 const last=localStorage.getItem('lastBackup')
 form('Encrypted backup',
 '<p>Last download started in this browser: '+(last?new Date(Number(last)).toLocaleString():'none')+'.</p>'+
 '<p>Back up after events, collections and semester closing. Save two copies in separate private locations. Keep the passphrase separately. Losing it makes this backup unreadable.</p>'+
 field('pass','Backup passphrase · 15+ characters','','password','autocomplete="new-password" minlength="15" required')+
 field('repeat','Confirm passphrase','','password','autocomplete="new-password" required')+
 '<div id="progress" role="status"></div>','Download encrypted backup',async d=>{
 if(d.pass!==d.repeat)throw Error('The passphrases do not match.')
 const pages:Record<string,Uint8Array>={}
 let cursor='',revision='',part=0
 do{
 el('#progress').textContent='Preparing part '+(part+1)+'…'
 const page=await api('/backup',{cursor,revision})
 if(part&&revision!==page.revision)throw Error('The records changed. Restart the backup.')
 revision=page.revision
 pages[String(part++).padStart(6,'0')+'.json']=strToU8(JSON.stringify(page))
 cursor=page.next
 }while(cursor)
 const blob=await encrypt(zipSync(pages,{level:3}),d.pass)
 download(blob,'rollbook-'+new Date().toISOString().slice(0,10)+'.rollbook')
 localStorage.setItem('lastBackup',String(Date.now()))
 show('Download started','<p>Verify that your backup file was saved before leaving. Follow the recovery guide to test it on a separate installation.</p>'+btn('Done','close'))
 })
}