import { defineConfig } from 'vitest/config'
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-pool-workers'
export default defineConfig({
  plugins: [cloudflareTest({
    miniflare: { d1Databases: ['DB'], compatibilityDate: '2026-04-01',
      bindings: { TEST_MIGRATIONS: await readD1Migrations('./migrations') } }
  })],
  test: {
    include: ['**/*.test.ts'], setupFiles: ['./core/tests/setup.ts'],
    fileParallelism: false, testTimeout: 180000, hookTimeout: 180000
  }
})
