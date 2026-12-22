// Run locally, without a network connection. Write to a fresh file outside the project.
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,relative,isAbsolute} from 'node:path'
import {fileURLToPath} from 'node:url'
import {unzipSync,strFromU8} from 'fflate'
import {createDecipheriv,pbkdf2Sync} from 'node:crypto'

export function decode(bytes,password){
 if(bytes.length<54||bytes.subarray(0,9).toString()!=='ROLLBOOK1')throw Error('Unsupported backup file')
 const key=pbkdf2Sync(password,bytes.subarray(9,25),600000,32,'sha256')
 const cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(25,37))
 cipher.setAuthTag(bytes.subarray(-16))
 const parts=unzipSync(Buffer.concat([cipher.update(bytes.subarray(37,-16)),cipher.final()]))
 const pages=Object.keys(parts).sort().map((name,i)=>{
  if(name!==String(i).padStart(6,'0')+'.json')throw Error('Backup is missing a page')
  return JSON.parse(strFromU8(parts[name]))
 })
 if(!pages.length||pages.at(-1).next||pages.some(p=>p.revision!==pages[0].revision||!Array.isArray(p.rows)))throw Error('Inconsistent backup')
 return pages
}
function quote(column){
 if(!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(column))throw Error('Unsupported identifier')
 return '"'+column+'"'
}
function literal(value){
 if(value===null)return 'NULL'
 if(typeof value==='number'&&Number.isFinite(value))return String(value)
 if(typeof value!=='string'||value.includes('\0'))throw Error('Unsupported field')
 return "'"+value.replaceAll("'","''")+"'"
}
export function makeSql(pages){
 const statements=['PRAGMA defer_foreign_keys = ON;']
 for(const page of pages){
  if(!page.rows.length)continue
  if(/^(sqlite_|_cf_|sessions|shares|login_attempts|lookup_codes|chunks|operations|preconditions|appeals|appeal_images)/i.test(page.table))throw Error('Invalid backup table')
  for(const source of page.rows){
   // Large event deletions store the snapshot before the change, enrollments after.
   const field=page.table==='changes'?(source.before_json?.length>20000?'before_json':'after_json')
    :page.table==='import_undos'?'conflicts':null
   const chunks=field&&source[field]?.length>20000?source[field].match(/[\s\S]{1,20000}/gu):null
   const row=chunks?{...source,[field]:chunks[0]}:source
   const columns=Object.keys(row)
   const statement='INSERT INTO '+quote(page.table)+' ('+columns.map(quote).join(',')+') VALUES ('+columns.map(k=>
     page.table==='revisions'&&row.scope==='bootstrap'&&k==='seq'
      ? "(SELECT COALESCE(MAX(seq),0)+1 FROM revisions WHERE scope='bootstrap')"
      :literal(row[k])).join(',')+');'
   if(Buffer.byteLength(statement)>99000)throw Error('Record exceeds D1 statement limits. Restore to isolated SQLite first.')
   statements.push(statement)
   for(const part of chunks?.slice(1)??[]){
    const where=page.table==='changes'
     ? 'revision_id='+literal(row.revision_id)+' AND ordinal='+literal(row.ordinal)
     : 'batch='+literal(row.batch)
    statements.push('UPDATE '+quote(page.table)+' SET '+field+'='+field+'||'+literal(part)+' WHERE '+where+';')
   }
  }
 }
 return statements.join('\n')+'\n'
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [input,output]=process.argv.slice(2)
 if(!input||!output||!process.env.ROLLBOOK_BACKUP_PASSWORD)throw Error('Provide an encrypted file, a new SQL destination and ROLLBOOK_BACKUP_PASSWORD.')
 const rel=relative(fileURLToPath(new URL('../',import.meta.url)),resolve(output))
 if(!isAbsolute(rel)&&!rel.startsWith('..'))throw Error('Write private data outside the project.')
 const pages=decode(readFileSync(input),process.env.ROLLBOOK_BACKUP_PASSWORD)
 writeFileSync(output,makeSql(pages),{flag:'wx',mode:0o600})
 console.log('Decrypted data for a clean, migrated installation. Verify totals before use.')
}
