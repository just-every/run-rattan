import {example} from './close.mjs'
// Hosted isolated proof. Never expose the private development entry in logs.
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'

const rer=(...args)=>execFileSync('pnpm',['exec','rer',...args],{encoding:'utf8',stdio:'pipe',timeout:360000})
let browser
try {
  const output=rer('dev')
  const address=output.match(/^RER_OPEN (\S+)/m)?.[1]
  if(!address || !['localhost','127.0.0.1'].includes(new URL(address).hostname)) throw Error('Local owner entry missing')
  const origin=new URL(address).origin
  browser=await chromium.launch()
  const page=await browser.newPage()
  await page.goto(address)
  await page.waitForURL(url=>url.pathname==='/app')
  await page.getByRole('link',{name:'Start a shadow close'}).click()
  for (const [key,value] of Object.entries(example)) await page.locator('[name="'+key+'"]').fill(value)
  await page.getByRole('button',{name:'Reconcile statement'}).click()
  await page.waitForSelector('[data-cents="1500"]')
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:930})
    await page.locator('details summary').first().click()
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    assert.ok((await page.locator('details').first().innerText()).includes(example.intro))
    await page.reload()
    assert.equal(await page.locator('[data-cents]').getAttribute('data-cents'),'1500')
    console.log('Native owner, overlapping claims, collection and refund reconciled at',width)
  }
} catch(error) {
  const message=String(error.message).split('\n')[0].replace(/https?:\S+/g,'[address]')
  console.error(error.name,message.slice(0,160))
  process.exitCode=1
} finally {
  await browser?.close()
  try {rer('dev','--stop')} catch {console.error('Could not stop development copy');process.exitCode=1}
}
