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
