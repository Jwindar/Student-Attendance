import Papa from 'papaparse'
import {api,actions,btn,check,el,esc,field,form,modal,money,select,show,table} from './ui'
import {state as s,saved} from './state'

actions.csv=async day=>{
 const {batches}=await api('/days/'+day+'/imports')
 const previous=batches.length?'<details><summary>Previous imports</summary>'+table(['Time','Editor','Checked',''],batches.map((b:any)=>[esc(new Date(b.time).toLocaleString()),esc(b.actor),esc(b.count),b.undone?'Undone':btn('Undo','undoBatch:'+b.revisionId)]))+'</details>':''
 form('Import attendance',previous+'<p>Use a CSV with a header row, student IDs and local timestamps. Use YYYY-MM-DD HH:mm local times, up to 2,000 rows. Leading zeros in IDs are preserved.</p><label>Attendance CSV<input name="csv" type="file" accept=".csv,text/csv" required></label>','Map columns',async (_,f)=>{
 const file=el<HTMLInputElement>('[type=file]',f).files![0]
 if(file.size>2000000)throw Error('Split files larger than 2 MB before importing.')
 const result=Papa.parse<string[]>(await file.text(),{skipEmptyLines:'greedy'})
 if(result.errors.length)throw Error(result.errors[0].message)
 const [headers,...rows]=result.data
 if(!rows.length||headers.length<2)throw Error('Choose a CSV with a header and at least one data row.')
 const names=headers.map((h,i)=>[String(i),h])
 const match=(rx:RegExp,fallback='')=>names.find(([,h])=>rx.test(h))?.[0]??fallback
 form('Match CSV columns',table(headers,rows.slice(0,3).map(r=>r.map(esc)))+
 '<p>Times must match this event’s calendar date and saved attendance windows.</p>'+
 select('number','ID number',names,match(/number|\bid\b/i))+
 select('stamp','Local timestamp or date',names,match(/stamp|date/i,'1'))+
 select('time','Separate time column',[['','Already in timestamp'],...names]),'Review import',async d=>{
 const cols=[d.number,d.stamp,...(d.time?[d.time]:[])]
 if(new Set(cols).size!==cols.length)throw Error('Use a different column for each field.')
 const payload={rows:rows.map(row=>({number:row[+d.number]?.trim()||'',timestamp:[row[+d.stamp],d.time?row[+d.time]:''].join(' ').trim()}))}
 const result=await api('/days/'+day+'/imports/preview',payload)
 form('Review attendance import','<p>'+esc(result.count)+' of '+rows.length+' rows ready to apply.</p>'+table(['Line','ID','Result','Checkpoint'],result.rows.map((row:any,i:number)=>[String(i+2),esc(payload.rows[i]?.number),esc(row.status),esc(row.kind)]))+'<p>Only eligible checks will be added. Manual decisions are protected.</p>', 'Apply import',async()=>{
 const savedBatch=await api('/days/'+day+'/imports/confirm',{token:result.token})
 await saved('Import complete')
 show('Import complete','<p>This batch is in version history. You can undo the unchanged checks together.</p>'+btn('Undo batch','undoBatch:'+savedBatch.revisionId)+btn('Done','close','primary'))
 },true)
 if(!result.count)el<HTMLButtonElement>('[type=submit]',modal).disabled=true
 },true)
 })
}
actions.undoBatch=id=>form('Undo import','<p>Later edits will be preserved.</p>'+field('reason','Reason'),'Undo unchanged entries',async v=>{
 const result=await api('/imports/'+id+'/undo',v)
 await saved('Restored '+result.restored+' · Skipped '+result.skipped)
 if(result.conflicts?.length)show('Later edits preserved',table(['ID','Checkpoint'],result.conflicts.map((c:any)=>[esc(c.number),esc(c.kind)])))
})
actions.finalize=async day=>{
 const base='/days/'+day+'/finalize/'
 const preview=await api(base+'preview',{})
 form('Review fines','<p>Unchecked required boxes will be counted as missed. Excused attendance carries no fine.</p>'+
 table(['Group','People affected','Missed checks','Charge change'],preview.groups.map((g:any)=>[esc(g.group),esc(g.affected),esc(g.missing),money(g.delta)]))+
 '<div class="spread"><strong>Total change</strong><strong>'+money(preview.delta)+'</strong></div>'+check('accept','I reviewed the missing checks and rates.'),'Finalize event',async d=>{
 if(!d.accept)throw Error('Review and confirm the charges first.')
 await api(base+'confirm',{token:preview.token});await saved('Event finalized')
 },true)
}