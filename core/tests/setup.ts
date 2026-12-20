import { applyD1Migrations, env } from 'cloudflare:test'
declare module 'cloudflare:workers' {
  interface Env { DB: D1Database, TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1] }
}
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)
