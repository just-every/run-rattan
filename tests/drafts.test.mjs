import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installation } from './installation.mjs'
import { autonomousPolicy } from './agent-signing.mjs'
import { member } from './recipient.mjs'
import { origin } from './close.mjs'

const code=reply=>reply._meta?.['com.runeditrun/error']?.code??reply.error?.data?.code
const write={scope:'rattan:draft:manage'},read={scope:'rattan:draft:read'}
const idea={id:'studio',proposal:'Consider introductions from design studios.'}

test('An owner can reopen a private proposal without agreeing any terms',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'programme-'))
  const state=await installation(t,join(dir,'installation.sqlite'))
  t.after(()=>rmSync(dir,{recursive:true}))
  const {tool,cookie,request}=state
  await state.adopt(autonomousPolicy())
  const page=(path,session)=>request(new Request(origin+path,{headers:session?{cookie:session}:{}}))
  const preview=(await tool('programme.preview',{data:{}},{scope:'rattan:programme:read'})).structuredContent
  assert.equal(preview.revision,0)
  assert.ok(preview.result.unresolved.some(issue=>issue.field==='rateBps'))
  const args={data:idea,revision:preview.revision,idempotency_key:'first'}
  const save=params=>tool('draft.save',params,write)
  const saved=(await save(args)).structuredContent
  assert.deepEqual(saved,{revision:1,result:{id:idea.id}})
  state.reopen()
  assert.deepEqual((await save(args)).structuredContent,saved)
  assert.equal(code(await save({...args,idempotency_key:'stale'})),'revision_conflict')
  assert.deepEqual((await save({...args,revision:1,idempotency_key:'same'})).structuredContent,saved)
  assert.equal(code(await save({data:{...idea,proposal:'Replace'},revision:1,idempotency_key:'replace'})),'invalid_arguments')
  const lookup={data:saved.result}
  const draft=(await tool('draft.read',lookup,read)).structuredContent.result
  assert.equal(draft.proposal,idea.proposal)
  assert.deepEqual(draft.terms,{})
  assert.deepEqual(draft.unresolved,preview.result.unresolved)
  assert.equal((await tool('draft.read',{data:{id:'absent'}},read)).isError,true)
  const home=await (await page('/app',cookie)).text()
  assert.match(home,/href="\/app\/drafts"/)
  const owner=await page('/app/drafts',cookie)
  assert.ok((await owner.text()).includes(idea.proposal))
  assert.equal((await page('/app/drafts')).status,303)
  const other=await member(state,'reader')
  assert.equal((await page('/app/drafts',other.cookie)).status,403)
  assert.equal((await tool('draft.read',lookup,other.token)).isError,true)
  assert.equal(code(await tool('draft.read',lookup,write)),'insufficient_scope')
  assert.equal(code(await tool('draft.save',args,read)),'insufficient_scope')
  assert.equal(code(await tool('programme.publish',args,write)),'insufficient_scope')
  assert.deepEqual((await tool('programme.read')).structuredContent,{revision:1,result:{versions:[],nextOffset:null}})
  state.sql.exec('UPDATE bs_settings SET stopped=1')
  assert.equal((await tool('draft.read',lookup,read)).status,401)
  assert.equal((await save(args)).status,401)
})

test('Partial terms preserve assumptions and zero values without publishing or exposing markup',async t=>{
  const {adopt,tool,request,cookie}=await installation(t)
  await adopt(autonomousPolicy())
  const terms={track:'agency',rateBps:1200,bounty:0,windowDays:null}
  const data={...idea,source:'https://studio.example.test/annual',assumptions:'<em>Trial rate</em>',terms}
  const args={revision:0,idempotency_key:'partial',data}
  const saved=(await tool('draft.save',args,write)).structuredContent
  const {result}= (await tool('draft.read',{data:saved.result},read)).structuredContent
  for(const [key,value] of Object.entries(data))assert.deepEqual(result[key],value)
  assert.ok(result.unresolved.some(issue=>issue.field==='windowDays'))
  const html=await (await request(new Request(origin+'/app/drafts',{headers:{cookie}}))).text()
  assert.ok(html.includes(data.source)&&html.includes('&lt;em&gt;Trial rate&lt;/em&gt;'))
  assert.ok(!html.includes(data.assumptions))
  assert.equal((await tool('programme.publish',{revision:1,data:terms,idempotency_key:'incomplete'})).isError,true)
  const workspace=(await tool('workspace.read')).structuredContent
  assert.equal(workspace.revision,1)
  assert.deepEqual(workspace.result.programmes,[])
  assert.ok(!JSON.stringify(workspace).includes(data.proposal))
})
