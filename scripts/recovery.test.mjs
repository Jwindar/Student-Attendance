import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {zipSync,strToU8} from 'fflate'
import {decode,makeSql} from './recover.mjs'
import {encrypt} from '../client/encrypt.ts'

test('browser encryption and isolated SQLite recovery preserve literal values',async()=>{
 const page={revision:'x',table:'sample',rows:[{name:"O'Neil",number:'0017',amount:2500}],next:''}
 const bytes=zipSync({'000000.json':strToU8(JSON.stringify(page))})
 const blob=await encrypt(bytes,'synthetic passphrase')
 const input=Buffer.from(await blob.arrayBuffer())
 assert.throws(()=>decode(input,'incorrect'))
 const pages=decode(input,'synthetic passphrase')
 const db=new DatabaseSync(':memory:')
 db.exec('CREATE TABLE sample (name,number,amount)')
 db.exec(makeSql(pages))
 assert.deepEqual({...db.prepare('SELECT * FROM sample').get()},page.rows[0])
 db.close()
 input[38]^=1
 assert.throws(()=>decode(input,'synthetic passphrase'))
 assert.throws(()=>makeSql([{...page,table:'sessions'}]))
})

test('owner setup on a fresh recovery database does not conflict with older setup history',()=>{
 const db=new DatabaseSync(':memory:')
 db.exec("CREATE TABLE revisions(scope,seq,actor,UNIQUE(scope,seq)); INSERT INTO revisions VALUES('bootstrap',1,'new')")
 db.exec(makeSql([{table:'revisions',rows:[{scope:'bootstrap',seq:1,actor:'old'},{scope:'bootstrap',seq:2,actor:'previous'}]}]))
 assert.deepEqual(db.prepare('SELECT seq FROM revisions ORDER BY seq').all().map(r=>r.seq),[1,2,3])
 db.close()
})

test('large enrollment and deletion history restores without oversized SQL or split Unicode',()=>{
 const db=new DatabaseSync(':memory:')
 db.exec('CREATE TABLE changes (revision_id,ordinal,before_json,after_json,PRIMARY KEY(revision_id,ordinal))')
 const before_json=JSON.stringify({postings:Array(1500).fill(['a'.repeat(36),'b'.repeat(36),2500])})
 const after_json=JSON.stringify(Array(3000).fill({name:"O'Neil 🎓",personId:'test-0001'}))
 db.exec('CREATE TABLE import_undos (batch PRIMARY KEY,conflicts)')
 const conflicts=JSON.stringify(Array(2000).fill({kind:'AM_IN',number:'000000000000000000000000000000'}))
 const sql=makeSql([{table:'changes',rows:[{revision_id:'r',ordinal:0,after_json},{revision_id:'r',ordinal:1,before_json,after_json:'{}'}]},
  {table:'import_undos',rows:[{batch:'b',conflicts}]}])
 for(const line of sql.split('\n'))assert.ok(Buffer.byteLength(line)<99000)
 db.exec(sql)
 assert.equal(db.prepare('SELECT conflicts FROM import_undos').get().conflicts,conflicts)
 assert.equal(db.prepare('SELECT after_json FROM changes WHERE ordinal=0').get().after_json,after_json)
 assert.equal(db.prepare('SELECT before_json FROM changes WHERE ordinal=1').get().before_json,before_json)
 db.close()
})
