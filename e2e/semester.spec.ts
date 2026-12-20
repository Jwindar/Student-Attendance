import {test,expect} from '@playwright/test'
import worker from '../src/index'
import {env,reset} from '../core/tests/database'
import {resolve} from 'node:path'
import {readFileSync} from 'node:fs'

test.beforeEach(async({context})=>{
 reset()
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url())
  if(url.origin!=='https://rollbook.test')return route.abort()
  if(url.pathname.startsWith('/api/')){
   const request=new Request(url.href,{method:req.method(),headers:await req.allHeaders(),body:req.postData()??undefined})
   const result=await worker.fetch(request,{DB:env.DB as unknown as D1Database,BOOTSTRAP_SECRET:'synthetic-owner-phrase'})
   await route.fulfill({status:result.status,headers:Object.fromEntries(result.headers),body:await result.text()})
  }else{
   const path=url.pathname.startsWith('/assets/')||url.pathname.endsWith('.svg')?url.pathname:'/index.html'
   await route.fulfill({path:resolve('dist','.'+path)})
  }
 })
})

test('practice mode works without the API on a phone',async({page})=>{
 let requests=0
 page.on('request',r=>{if(r.url().includes('/api/'))requests++})
 await page.setViewportSize({width:390,height:844})
 await page.goto('https://rollbook.test/demo')
 await page.locator('#schedule').selectOption('PM')
 await expect(page.getByText('AM',{exact:true})).toHaveCount(0)
 await expect(page.locator('tbody tr').first().getByRole('checkbox')).toHaveCount(3)
 await page.locator('#uniform').uncheck()
 const first=page.locator('tbody tr').first()
 const old=await first.locator('.money').textContent()
 await first.getByRole('checkbox').first().click()
 await expect(first.locator('.money')).not.toHaveText(old!)
 expect(requests).toBe(0)
})

test('owner creates a term, adds a student, opens an event and saves one check',async({page})=>{
 const field=(name:string)=>page.locator('[name="'+name+'"]')
 const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
 const submit=()=>page.locator('button[type=submit]').click()
 await page.goto('https://rollbook.test/')
 await field('secret').fill('synthetic-owner-phrase')
 await field('name').fill('Test Administrator')
 await field('login').fill('0001')
 await field('password').fill('long synthetic test phrase')
 await submit()
 await click('＋ New semester')
 await click('Create empty semester')
 await click('Roster')
 await click('＋ Add student')
 await field('number').fill('0017')
 await field('surname').fill('Sample')
 await field('given').fill('Tala')
 await click('Review')
 await click('Confirm addition')
 await expect(page.locator('tbody')).toContainText('0017')
 await click('Attendance')
 await expect(page.locator('tbody tr .money')).toHaveText('₱0')
 await click('＋ Event')
 await field('title').fill('General Assembly')
 await field('date').fill('2026-08-10')
 await field('AM').uncheck()
 await field('studentPM_IN').fill('250')
 await click('Save event')
 await expect(page.locator('dialog')).not.toBeVisible()
 await click('Events')
 await click('Open attendance')
 await expect(page.locator('.grid tbody input')).toHaveCount(2)
 const box=page.locator('.grid tbody input').first()
 await box.check()
 await expect(page.locator('#sync')).toHaveText('Saved')
 await page.reload()
 await expect(box).toBeChecked()
 await expect(page.locator('tbody tr .money')).toHaveText('₱0')
 await page.setViewportSize({width:390,height:844})
 await page.locator('#focus').selectOption({index:1})
 await expect(page.locator('.grid tbody input')).toHaveCount(1)
 await click('Sign out')
 await expect(page.getByText('Welcome back')).toBeVisible()
})