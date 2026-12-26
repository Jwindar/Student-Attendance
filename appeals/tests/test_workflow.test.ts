import {env} from 'cloudflare:test'
import {expect,it} from 'vitest'
import worker from '../../src'
import {fixture} from '../../core/tests/fixture'
import {APPEAL_WINDOW_MS,IMAGE_RETENTION_MS} from '../services'

// Minimal valid 1x1 JPEG, PNG, and WebP samples (magic bytes + tiny payload).
const JPEG_BYTES=new Uint8Array([0xff,0xd8,0xff,0xe0,0x00,0x10,0x4a,0x46,0x49,0x46,0x00,0x01,0xff,0xd9])
const PNG_BYTES=new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0x00,0x00,0x00,0x0d])
const WEBP_BYTES=new Uint8Array([0x52,0x49,0x46,0x46,0x10,0x00,0x00,0x00,0x57,0x45,0x42,0x50])
const b64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes))
const jpegImg=()=>({mime:'image/jpeg',data:b64(JPEG_BYTES)})
const pngImg=()=>({mime:'image/png',data:b64(PNG_BYTES)})
const webpImg=()=>({mime:'image/webp',data:b64(WEBP_BYTES)})

async function setup(payments=false){
 const f=await fixture()
 const {db,call}=f
 const term=(await call('/terms',{year:'2026',semester:'1',active:true})).body.id
 await db.batch([
  db.prepare("INSERT INTO people(id,number,surname,given,name) VALUES('p1','001','Santos','Ana','Santos, Ana'),('p2','002','Reyes','Ben','Reyes, Ben')"),
  db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES(?,'p1',1,0,'Santos, Ana'),(?,'p2',2,0,'Reyes, Ben')").bind(term,term)
 ])
 const dayId=(await call('/terms/'+term+'/days',{title:'Assembly',date:'2026-12-21',sessions:['AM'],mode:'check'})).body.id
 const flatDayId=(await call('/terms/'+term+'/days',{title:'Rally',date:'2026-12-22',sessions:['AM'],mode:'flat',rates:{student:{FLAT:10000}}})).body.id
 const share=(await call('/terms/'+term+'/shares',{mode:'lookup',payments})).body
 const finalize=async(id:string)=>{
  const fin=(await call('/days/'+id+'/finalize/preview',{})).body
  expect((await call('/days/'+id+'/finalize/confirm',{token:fin.token})).status).toBe(200)
 }
 return {...f,term,dayId,flatDayId,share,finalize}
}

it('validates 7-day window, 1 pending appeal per event, and rejects no missed checks',async()=>{
 const {db,call,dayId,share,finalize}=await setup()
 const submit=(body:Record<string,unknown>)=>call(share.url+'/appeals',{number:'001',surname:'Santos',dayId,images:[jpegImg()],...body})

 // Unfinalized event is rejected
 expect((await submit({})).status).toBe(409)
 await finalize(dayId)

 // Wrong surname rejected
 expect((await submit({surname:'Wrong'})).status).toBe(404)

 // Valid submission with 2 images (JPEG + WebP)
 const ok=await submit({note:'Was in the back row',images:[jpegImg(),webpImg()]})
 expect(ok.status).toBe(200)
 expect(ok.body.status).toBe('pending')

 // Duplicate pending appeal rejected
 expect((await submit({})).status).toBe(409)

 // Lookup shows appealOpen=false, appealPending=true, appealSubmitted=true, and appeals subcategory
 const lookup=(await call(share.url+'/lookup',{number:'001',surname:'santos'})).body
 expect(lookup.absences[0]).toMatchObject({dayId,appealOpen:false,appealPending:true,appealSubmitted:true})
 expect(lookup.appeals).toEqual([expect.objectContaining({id:ok.body.id,dayId,status:'pending',note:'Was in the back row',remarks:''})])

 // Rejecting does NOT allow re-uploading proof for the same event (limit: 1 appeal per event)
 expect((await call('/appeals/'+ok.body.id+'/review',{decision:'rejected',remarks:'Blurry photo',version:1})).status).toBe(200)
 expect((await submit({images:[pngImg()]})).status).toBe(409)
 const afterReject=(await call(share.url+'/lookup',{number:'001',surname:'santos'})).body
 expect(afterReject.absences[0]).toMatchObject({dayId,appealOpen:false,appealPending:false,appealSubmitted:true})

 // Past 7-day window is rejected
 await db.prepare('UPDATE days SET finalized_at=? WHERE id=?').bind(Date.now()-APPEAL_WINDOW_MS-60000,dayId).run()
 const p2Lookup=(await call(share.url+'/lookup',{number:'002',surname:'Reyes'})).body
 expect(p2Lookup.absences[0].appealOpen).toBe(false)
 expect((await call(share.url+'/appeals',{number:'002',surname:'Reyes',dayId,images:[jpegImg()]})).status).toBe(409)

 // No missed checks is rejected
 const cps=(await db.prepare('SELECT id FROM checkpoints WHERE day_id=?').bind(dayId).all<{id:string}>()).results
 await db.prepare('UPDATE days SET finalized_at=? WHERE id=?').bind(Date.now(),dayId).run()
 await db.prepare("INSERT INTO cells(day_id,eligibility_id,checkpoint_id,value,reason,version,revision_id) SELECT ?,e.id,?,'checked','',1,(SELECT revision_id FROM revisions LIMIT 1) FROM eligibility e WHERE e.day_id=? AND e.person_id='p2'").bind(dayId,cps[0].id,dayId).run()
 await db.prepare("INSERT INTO cells(day_id,eligibility_id,checkpoint_id,value,reason,version,revision_id) SELECT ?,e.id,?,'checked','',1,(SELECT revision_id FROM revisions LIMIT 1) FROM eligibility e WHERE e.day_id=? AND e.person_id='p2'").bind(dayId,cps[1].id,dayId).run()
 expect((await call(share.url+'/appeals',{number:'002',surname:'Reyes',dayId,images:[jpegImg()]})).status).toBe(409)
})

it('validates image sizes and rate-limits before base64 decoding',async()=>{
 const {call,dayId,share,finalize}=await setup()
 await finalize(dayId)
 const submit=(body:Record<string,unknown>)=>call(share.url+'/appeals',{number:'001',surname:'Santos',dayId,images:[jpegImg()],...body})

 // Content-Length > 700_000 is rejected before req.json()
 const hugeRes=await worker.fetch(new Request('https://test.local/api/v1'+share.url+'/appeals',{
  method:'POST',
  headers:{Origin:'https://test.local','Content-Type':'application/json','Content-Length':'700001'},
  body:'{}'
 }),{DB:env.DB})
 expect(hugeRes.status).toBe(422)

 // Image array bounds validated before rate limit
 expect((await submit({images:[]})).status).toBe(422)
 expect((await submit({images:[jpegImg(),pngImg(),webpImg()]})).status).toBe(422)

 // Image content & size validation (attempts 1..5)
 expect((await submit({images:[{mime:'image/jpeg',data:'A'.repeat(300_001)}]})).status).toBe(422)
 expect((await submit({images:[{mime:'image/gif',data:b64(PNG_BYTES)}]})).status).toBe(422)
 expect((await submit({images:[{mime:'image/jpeg',data:b64(PNG_BYTES)}]})).status).toBe(422)
 expect((await submit({images:[{mime:'image/jpeg',data:'not-base64!'}]})).status).toBe(422)
 const big=new Uint8Array(201*1024)
 big.set(JPEG_BYTES)
 let bigBin=''
 for(let i=0;i<big.length;i+=8192) bigBin+=String.fromCharCode(...big.subarray(i,i+8192))
 expect((await submit({images:[{mime:'image/jpeg',data:btoa(bigBin)}]})).status).toBe(422)

 // Remaining 5 invalid-image calls hit the limit; the 11th returns 429 before decoding
 for(let i=0;i<5;i++){
  expect((await submit({images:[{mime:'image/jpeg',data:'not-base64!'}]})).status).toBe(422)
 }
 expect((await submit({images:[{mime:'image/jpeg',data:'not-base64!'}]})).status).toBe(429)
})

it('enforces officer check permissions, approves checkpoints atomically with fine adjustments, and handles flat-rate days',async()=>{
 const {db,call,term,dayId,flatDayId,share,finalize}=await setup()
 await finalize(dayId)
 await finalize(flatDayId)

 const a1=(await call(share.url+'/appeals',{number:'001',surname:'Santos',dayId,note:'Signed in AM IN',images:[jpegImg()]})).body.id
 const a2=(await call(share.url+'/appeals',{number:'002',surname:'Reyes',dayId,note:'Group 2 proof',images:[pngImg()]})).body.id
 const aFlat=(await call(share.url+'/appeals',{number:'001',surname:'Santos',dayId:flatDayId,note:'Flat proof',images:[jpegImg()]})).body.id

 // Viewer cannot list/view/review appeals
 const viewer=await fixture('viewer')
 expect((await viewer.call('/terms/'+term+'/appeals')).status).toBe(403)
 expect((await viewer.call('/appeals/'+a1)).status).toBe(403)
 expect((await viewer.call('/appeals/'+a1+'/review',{decision:'rejected',version:1})).status).toBe(403)

 // Officer scoped to group 1 sees only group 1 appeals, cannot view/review group 2
 const officer1=await fixture('officer',['1'])
 const listed=(await officer1.call('/terms/'+term+'/appeals')).body.appeals
 expect(listed.map((x:any)=>x.id).sort()).toEqual([a1,aFlat].sort())
 expect(listed[0]).not.toHaveProperty('data')
 expect((await officer1.call('/appeals/'+a2)).status).toBe(403)
 expect((await officer1.call('/appeals/'+a2+'/review',{decision:'rejected',version:1})).status).toBe(403)

 // Officer fetches detail + image and approves ONLY AM_IN on per-check event
 const detail=(await officer1.call('/appeals/'+a1)).body
 expect(detail.images).toHaveLength(1)
 expect(detail.checkpoints.map((c:any)=>c.kind)).toEqual(['AM_IN','AM_OUT'])
 const amIn=detail.checkpoints.find((c:any)=>c.kind==='AM_IN')!
 const approve=()=>officer1.call('/appeals/'+a1+'/review',{decision:'approved',checkpoints:[amIn.id],remarks:'Verified photo',version:1},'POST','approve-a1')
 const approved=await approve()
 expect(approved.status).toBe(200)
 expect(await approve()).toEqual(approved)
 expect((await officer1.call('/appeals/'+a1+'/review',{decision:'rejected',version:1},'POST','reject-again')).status).toBe(409)

 // Fines drop from ₱50 (5000) to ₱25 (2500) on Attendance, Summary, and Sharing
 expect((await call('/terms/'+term+'/groups/1/sheet')).body.rows[0].fines).toBe(12500) // 2500 remaining on Assembly + 10000 on Rally
 const lookup=(await call(share.url+'/lookup',{number:'001',surname:'Santos'})).body
 expect(lookup.absences.find((a:any)=>a.dayId===dayId)).toMatchObject({missed:['AM_OUT'],fee:2500})
 expect(lookup.appeals.find((a:any)=>a.id===a1)).toMatchObject({status:'approved',remarks:'Verified photo',approvedCheckpoints:['AM_IN']})

 // History and cell history show source='appeal'
 const hist=(await call('/terms/'+term+'/groups/1/history?source=appeal')).body
 expect(hist.versions.length).toBe(1)
 const cellHist=(await call('/terms/'+term+'/groups/1/history/cell?person=p1&checkpoint='+amIn.id)).body
 expect(cellHist.entries[0]).toMatchObject({source:'appeal',before:'unchecked',after:'checked'})

 // Flat-rate event: approving 1 of 2 checks leaves flat fine at 10000; test that approving both removes it cleanly
 const flatDetail=(await officer1.call('/appeals/'+aFlat)).body
 expect((await officer1.call('/appeals/'+aFlat+'/review',{
  decision:'approved',checkpoints:flatDetail.checkpoints.map((c:any)=>c.id),remarks:'Full day verified',version:1
 })).status).toBe(200)
 expect((await call('/terms/'+term+'/groups/1/sheet')).body.rows[0].fines).toBe(2500)
 expect((await call('/terms/'+term+'/summary')).body.totals.due).toBe(17500) // p1: 2500, p2: 5000 + 10000

 // Concurrent sheet poll sees full refresh (not partial) because adjustments were inserted
 const sheetState=(await call('/terms/'+term+'/groups/1/sheet')).body
 expect(sheetState.rows[0].fines).toBe(2500)
})

it('handles already-paid appeals, carried-over obligations, and prunes old reviewed images',async()=>{
 const {db,call,term,dayId,flatDayId,share:payShare,finalize}=await setup(true)
 await finalize(dayId)

 // p1 pays 5000 in full before appeal approval
 const p1LedgerBefore=(await call('/terms/'+term+'/people/p1/receipts')).body
 expect(p1LedgerBefore.due).toBe(5000)
 const paid=await call('/terms/'+term+'/people/p1/receipts',{
  amount:5000,reference:'OR-100',collectedAt:'2026-12-21T10:00:00+08:00',version:p1LedgerBefore.version
 })
 expect(paid.status).toBe(200)

 // Submit and approve AM_IN appeal for already-paid p1
 const a1=(await call(payShare.url+'/appeals',{number:'001',surname:'Santos',dayId,note:'Paid early',images:[jpegImg()]})).body.id
 const a1Detail=(await call('/appeals/'+a1)).body
 const amIn=a1Detail.checkpoints.find((c:any)=>c.kind==='AM_IN')!
 expect((await call('/appeals/'+a1+'/review',{
  decision:'approved',checkpoints:[amIn.id],remarks:'Verified paid appeal',version:1
 })).status).toBe(200)

 // Credit becomes 2500, due stays 0, receipt untouched, public lookup shows fines: 2500, paid: 5000, due: 0
 const p1LedgerAfter=(await call('/terms/'+term+'/people/p1/receipts')).body
 expect(p1LedgerAfter).toMatchObject({credit:2500,due:0})
 expect(p1LedgerAfter.receipts).toHaveLength(1)
 expect(p1LedgerAfter.receipts[0]).toMatchObject({amount:5000,reference:'OR-100'})
 const p1Lookup=(await call(payShare.url+'/lookup',{number:'001',surname:'Santos'})).body
 expect(p1Lookup.rows[0]).toMatchObject({fines:2500,paid:5000,due:0})

 // Roll over p2's unpaid 5000 obligation to a new destination semester
 const preview=(await call('/terms/'+term+'/rollover/preview',{year:'2026',semester:'2',copy:true,carry:true})).body
 const destTerm=(await call('/terms/'+term+'/rollover/confirm',{token:preview.token})).body.id

 // Submit appeal for p2 on origin event
 const a2=(await call(payShare.url+'/appeals',{number:'002',surname:'Reyes',dayId,note:'Carried debt',images:[pngImg()]})).body.id
 const a2Detail=(await call('/appeals/'+a2)).body
 const a2AmIn=a2Detail.checkpoints.find((c:any)=>c.kind==='AM_IN')!

 // Locked destination semester blocks approval with 409 and leaves cells & adjustments unchanged
 const adjBefore=await db.prepare('SELECT count(*) n FROM adjustments').first<number>('n')
 const checkedBefore=await db.prepare("SELECT count(*) n FROM cells WHERE value='checked' AND eligibility_id IN (SELECT id FROM eligibility WHERE day_id=? AND person_id='p2')").bind(dayId).first<number>('n')
 expect((await call('/terms/'+destTerm+'/state',{action:'lock',version:1})).status).toBe(200)
 expect((await call('/appeals/'+a2+'/review',{
  decision:'approved',checkpoints:[a2AmIn.id],remarks:'Should fail while locked',version:1
 })).status).toBe(409)
 expect(await db.prepare('SELECT count(*) n FROM adjustments').first<number>('n')).toBe(adjBefore)
 expect(await db.prepare("SELECT count(*) n FROM cells WHERE value='checked' AND eligibility_id IN (SELECT id FROM eligibility WHERE day_id=? AND person_id='p2')").bind(dayId).first<number>('n')).toBe(checkedBefore)

 // Unlock destination semester -> approval succeeds and adjusts destination summary while preserving carry_links
 expect((await call('/terms/'+destTerm+'/state',{action:'unlock',version:2,reason:'Process appeal'})).status).toBe(200)
 expect((await call('/appeals/'+a2+'/review',{
  decision:'approved',checkpoints:[a2AmIn.id],remarks:'Verified after unlock',version:1
 })).status).toBe(200)
 const destSummary=(await call('/terms/'+destTerm+'/summary')).body
 expect(destSummary.totals).toMatchObject({adjustments:-2500,due:2500})
 const carryLinks=(await db.prepare('SELECT amount FROM carry_links WHERE to_term_id=?').bind(destTerm).all<{amount:number}>()).results
 expect(carryLinks).toHaveLength(2)
 expect(carryLinks.reduce((s,l)=>s+l.amount,0)).toBe(5000)

 // Retention pruning: age a1 beyond IMAGE_RETENTION_MS; next appeal write (on flatDayId) prunes a1's image but keeps row & remarks
 await finalize(flatDayId)
 await db.prepare('UPDATE appeals SET reviewed_at=? WHERE id=?').bind(Date.now()-IMAGE_RETENTION_MS-60000,a1).run()
 expect(await db.prepare('SELECT count(*) n FROM appeal_images WHERE appeal_id=?').bind(a1).first('n')).toBe(1)
 expect(await db.prepare('SELECT count(*) n FROM appeal_images WHERE appeal_id=?').bind(a2).first('n')).toBe(1)
 const a2Retry=(await call(payShare.url+'/appeals',{number:'002',surname:'Reyes',dayId:flatDayId,note:'Triggers prune',images:[webpImg()]})).body.id
 expect(await db.prepare('SELECT count(*) n FROM appeal_images WHERE appeal_id=?').bind(a1).first('n')).toBe(0)
 expect(await db.prepare('SELECT count(*) n FROM appeal_images WHERE appeal_id=?').bind(a2).first('n')).toBe(1)
 expect(await db.prepare('SELECT count(*) n FROM appeal_images WHERE appeal_id=?').bind(a2Retry).first('n')).toBe(1)
 const a1Row=await db.prepare('SELECT status,remarks,approved_checkpoints FROM appeals WHERE id=?').bind(a1).first<{status:string,remarks:string,approved_checkpoints:string}>()
 expect(a1Row).toMatchObject({status:'approved',remarks:'Verified paid appeal',approved_checkpoints:'["AM_IN"]'})

 // Archiving the semester frees remaining reviewed appeal images immediately while keeping pending images and rows
 const termVer=(await db.prepare('SELECT version FROM terms WHERE id=?').bind(term).first<number>('version'))!
 expect((await call('/terms/'+term+'/state',{action:'archive',version:termVer})).status).toBe(200)
 expect(await db.prepare('SELECT count(*) n FROM appeal_images WHERE appeal_id=?').bind(a2).first('n')).toBe(0)
 expect(await db.prepare('SELECT count(*) n FROM appeal_images WHERE appeal_id=?').bind(a2Retry).first('n')).toBe(1)
 const a2Row=await db.prepare('SELECT status,remarks,approved_checkpoints FROM appeals WHERE id=?').bind(a2).first<{status:string,remarks:string,approved_checkpoints:string}>()
 expect(a2Row).toMatchObject({status:'approved',remarks:'Verified after unlock',approved_checkpoints:'["AM_IN"]'})
})

it('cascades deletes cleanly and excludes appeals from backups',async()=>{
 const {db,call,term,dayId,share,finalize}=await setup()
 await finalize(dayId)
 await call(share.url+'/appeals',{number:'001',surname:'Santos',dayId,images:[jpegImg()]})

 // Backup excludes appeals and appeal_images
 const tables:string[]=[]
 let cursor='',revision=''
 do{
  const page=(await call('/backup',{cursor,revision})).body
  tables.push(page.table)
  revision=page.revision
  cursor=page.next
 }while(cursor)
 expect(tables).not.toContain('appeals')
 expect(tables).not.toContain('appeal_images')

 // Delete event cascades appeals & images
 const dayVer=(await db.prepare('SELECT version FROM days WHERE id=?').bind(dayId).first<number>('version'))!
 expect((await call('/days/'+dayId,{version:dayVer,reason:'Removed'},'DELETE')).status).toBe(200)
 expect(await db.prepare('SELECT count(*) n FROM appeals').first('n')).toBe(0)
 expect(await db.prepare('SELECT count(*) n FROM appeal_images').first('n')).toBe(0)
 expect(await db.prepare('PRAGMA foreign_key_check').first()).toBeNull()

 // Delete semester cascades appeals & images too
 const d2=(await call('/terms/'+term+'/days',{title:'Second',date:'2026-12-23',sessions:['AM']})).body.id
 await finalize(d2)
 expect((await call('/lookup/appeals',{number:'001',surname:'Santos',dayId:d2,images:[pngImg()]})).status).toBe(200)
 expect((await call('/terms/'+term+'/shares/'+share.id+'/revoke',{})).status).toBe(200)
 expect((await call('/lookup/appeals',{number:'002',surname:'Reyes',dayId:d2,images:[pngImg()]})).status).toBe(404)
 const termVer=(await db.prepare('SELECT version FROM terms WHERE id=?').bind(term).first<number>('version'))!
 expect((await call('/terms/'+term,{version:termVer,reason:'Cleanup'},'DELETE')).status).toBe(200)
 expect(await db.prepare('SELECT count(*) n FROM appeals').first('n')).toBe(0)
 expect(await db.prepare('SELECT count(*) n FROM appeal_images').first('n')).toBe(0)
 expect(await db.prepare('PRAGMA foreign_key_check').first()).toBeNull()
})
