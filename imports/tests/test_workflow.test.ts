import {expect,it} from 'vitest'
import {fixture} from '../../core/tests/fixture'

async function setup(){
 const {db,call}=await fixture()
 const term=(await call('/terms',{year:'2026',semester:'1'})).body.id
 const path='/terms/'+term
 await db.prepare("INSERT INTO people(id,number,surname,given,name) VALUES('p','01','A','B','A B')").run()
 await db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES(?,'p',1,0,'A B')").bind(term).run()
 const {id}=(await call(path+'/days',{title:'Assembly',date:'2026-12-21',sessions:['AM'],uniform:true,windows:{AM_IN:['08:00','10:00'],AM_OUT:['10:00','12:00'],PM_IN:['12:00','15:00']}})).body
 expect((await call('/days/'+id+'/open',{version:1})).status).toBe(200)

 const base='/days/'+id+'/imports'
 const preview=async(times:string[])=> (await call(base+'/preview',{rows:times.map(time=>({number:'01',timestamp:'2026-12-21 '+time}))})).body
 const confirm=(token:string,key=crypto.randomUUID() as string)=>call(base+'/confirm',{token},'POST',key)
 return {db,call,base,preview,confirm,id}
}

it('test_cutoff_edges',async()=>{
 const {db,call,base,preview,confirm,id}=await setup()
 const times=['08:00','10:00','10:01','12:00','07:59','24:00']
 const p=await preview(times)
 expect(p.rows.map((r:any)=>r.status)).toEqual(['matched','matched','duplicate','disabled','outside','invalid'])
 expect(p.rows[1].kind).toBe('AM_OUT')
 const saved=await confirm(p.token,'retry')
 expect(saved.body.count).toBe(2)
 expect(await confirm(p.token,'retry')).toEqual(saved)
 expect((await confirm((await preview(times)).token)).body.count).toBe(0)
 const checkpoint=await db.prepare("SELECT id FROM checkpoints WHERE kind='AM_IN'").first('id')
 const edit=await call('/days/'+id+'/checks',{checks:[{person:'p',checkpoint,version:1,value:'unchecked'}]})
 expect(edit.status).toBe(200)
 expect((await preview(times)).rows[0].status).toBe('manual')
 const undo=await call('/imports/'+saved.body.revisionId+'/undo',{reason:'wrong file'})
 expect(undo.body).toMatchObject({restored:1,skipped:1,conflicts:[{number:'01',kind:'AM_IN'}]})
 expect((await call(base)).body.batches[0].undone).toBe(true)
 expect(await db.prepare("SELECT count(*) FROM cells WHERE value='checked'").first('count(*)')).toBe(0)
})

it('rejects a stale preview without partially applying other checks',async()=>{
 const {preview,confirm,db}=await setup()
 const p=await preview(['08:00','10:00'])
 expect((await confirm((await preview(['08:00'])).token)).status).toBe(200)
 expect((await confirm(p.token)).status).toBe(409)
 expect(await db.prepare('SELECT count(*) n FROM cells').first('n')).toBe(1)
})

it('resumes a private interrupted preview without duplicating chunks or accepting different input',async()=>{
 const {db,call,base,confirm}=await setup()
 const send=(time='08:00')=>call(base+'/preview',{rows:[{number:'01',timestamp:'2026-12-21 '+time}]},'POST','resume')
 await db.prepare("CREATE TRIGGER interrupt_import BEFORE INSERT ON chunks WHEN NEW.part=1 BEGIN SELECT RAISE(ABORT,'stale_state'); END").run()
 expect((await send()).status).toBe(409)
 await db.prepare('DROP TRIGGER interrupt_import').run()
 const op=await db.prepare('SELECT op FROM import_previews JOIN chunks USING(op) WHERE expires>unixepoch()').first('op')
 expect(op).toBeTruthy()
 expect(await db.prepare('SELECT count(*) n FROM cells').first('n')).toBe(0)
 expect((await send('10:00')).status).toBe(409)
 const resumed=await send()
 expect(resumed.status).toBe(200)
 expect(await send()).toEqual(resumed)
 expect(await db.prepare('SELECT count(*) n FROM chunks WHERE op=?').bind(op).first('n')).toBe(2)
 expect((await confirm(resumed.body.token)).body.count).toBe(1)
 expect(await db.prepare('SELECT count(*) n FROM chunks WHERE op=?').bind(op).first('n')).toBe(0)
})

it('lists and undoes published imports after recovery without preview metadata',async()=>{
 const {db,call,base,preview,confirm}=await setup()
 const {revisionId}=(await confirm((await preview(['08:00','10:00'])).token)).body
 await db.batch(['chunks','import_previews','operations'].map(table=>db.prepare('DELETE FROM '+table)))
 const undo='/imports/'+revisionId+'/undo'
 const other=await fixture('officer')
 expect((await other.call(base)).body.batches).toEqual([])
 expect((await other.call(undo,{reason:'wrong file'})).status).toBe(403)
 const restored=await fixture()
 expect((await restored.call(base)).body.batches).toMatchObject([{revisionId,count:2,undone:false}])
 expect((await restored.call(undo,{reason:'wrong file'})).body).toMatchObject({restored:2,skipped:0})
 expect((await call(base)).body.batches).toMatchObject([{revisionId,count:2,undone:true}])
})

it('undoes an import batch even after one imported student is removed from the roster',async()=>{
 const {db,call,base,confirm}=await setup()
 const term=await db.prepare('SELECT id FROM terms LIMIT 1').first<string>('id')
 await db.prepare("INSERT INTO people(id,number,surname,given,name) VALUES('q','02','C','D','C D')").run()
 await db.prepare("INSERT INTO memberships(term_id,person_id,year,officer,name) VALUES(?,'q',1,0,'C D')").bind(term).run()
 const dayId=base.split('/')[2]
 await db.prepare("INSERT INTO eligibility(id,term_id,day_id,person_id,group_id,officer,active) VALUES('e2',?,?,'q','1',0,1)").bind(term,dayId).run()
 const p=(await call(base+'/preview',{rows:[{number:'01',timestamp:'2026-12-21 08:00'},{number:'02',timestamp:'2026-12-21 08:00'}]})).body
 const {revisionId}=(await confirm(p.token)).body
 expect((await call('/terms/'+term+'/roster/q',{version:1,reason:'Dropped'},'DELETE')).status).toBe(200)
 expect((await call(base)).body.batches).toMatchObject([{revisionId,count:2,undone:false}])
 const undo=await call('/imports/'+revisionId+'/undo',{reason:'Wrong file'})
 expect(undo.status).toBe(200)
 expect(undo.body).toMatchObject({restored:1,skipped:1})
})
