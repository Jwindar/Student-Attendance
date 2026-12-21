import { applyD1Migrations, env } from 'cloudflare:test'
declare global { namespace Cloudflare {
  interface Env { DB: D1Database, TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1] }
} }
import {beforeEach} from 'vitest'
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)
// Workers isolates files. Clear application data between examples within one file.
const tables=await env.DB.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations' ORDER BY rowid DESC").all<{name:string}>()
beforeEach(async()=>{
 const statements=tables.results.filter(t=>/^[a-z_][a-z0-9_]*$/i.test(t.name)).map(t=>env.DB.prepare('DELETE FROM "' + t.name + '"'))
 await env.DB.batch([env.DB.prepare('PRAGMA defer_foreign_keys=ON'),...statements])
})
