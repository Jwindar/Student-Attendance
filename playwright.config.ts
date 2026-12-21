import {defineConfig} from '@playwright/test'
export default defineConfig({
 testDir:'./e2e',workers:1,timeout:240000,expect:{timeout:30000},
 use:{actionTimeout:15000,channel:process.env.ROLLBOOK_BROWSER||'chrome',headless:true,viewport:{width:1366,height:768}}
})