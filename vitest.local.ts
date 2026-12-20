import {defineConfig} from 'vitest/config'
import {fileURLToPath} from 'node:url'

export default defineConfig({
  resolve:{alias:{'cloudflare:test':fileURLToPath(new URL('./core/tests/local.ts',import.meta.url))}},
  test:{pool:'threads',include:['**/*.test.ts'],fileParallelism:false,testTimeout:60000}
})