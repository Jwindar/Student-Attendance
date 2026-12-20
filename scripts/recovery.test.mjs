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