// Fast local D1 subset. Cloudflare's test runtime remains the compatibility check.
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {beforeEach} from 'vitest'
let raw:DatabaseSync
class Statement {
  constructor(public q:string,public args:any[]=[]){}
  bind(...args:any[]){return new Statement(this.q,args)}
  async first(col?:string){const row=raw.prepare(this.q).get(...this.args);return (col?row?.[col]:row)??null}
  result(){
    const stmt=raw.prepare(this.q)
    const results=stmt.all(...this.args)
    const info=raw.prepare('SELECT changes() AS changes,last_insert_rowid() AS last_row_id').get()
    return {success:true,results,meta:{...info,rows_read:results.length}}
  }
  async run(){return this.result()}
  async all(){return this.result()}
  async raw(){return this.result().results.map(r=>Object.values(r))}
}
const DB={
  prepare:(q:string)=>new Statement(q),
  async exec(q:string){raw.exec(q)},
  async batch(stmts:Statement[]){
    raw.exec('BEGIN')
    try{const data=stmts.map(s=>s.result());raw.exec('COMMIT');return data}
    catch(e){raw.exec('ROLLBACK');throw e}
  }
}
export const env={DB}
function reset(){
 if(raw?.isOpen)raw.close()
 raw=new DatabaseSync(':memory:')
 raw.exec('PRAGMA foreign_keys=ON')
 for(const f of readdirSync('migrations').filter(f=>f.endsWith('.sql')).sort())
   raw.exec(readFileSync('migrations/'+f,'utf8'))
}
reset()
beforeEach(reset)
