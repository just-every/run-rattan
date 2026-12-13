import assert from 'node:assert/strict'
import {test} from 'node:test'
import {installation} from './installation.mjs'
import {autonomousPolicy} from './agent-signing.mjs'
import {example,origin,post} from './close.mjs'

const code=result=>result._meta?.['com.runeditrun/error']?.code??result.error?.data?.code
const done=result=>{
  assert.equal(code(result),undefined)
  return result.structuredContent
}
test('One credited agency, net refund, Pause, competing batches and a replayed receipt',async t=>{
  const {send,adopt,tool,call,cookie,request,sql}=await installation(t)
  assert.equal((await request(new Request(origin+'/app'))).status,303)
  assert.equal((await send('/mcp', {}, {cookie})).status,401)
  assert.equal((await tool('workspace.read')).status,401)
  await adopt(autonomousPolicy())
  assert.equal((await tool('workspace.read', {}, {sub:'unmapped'})).status,401)
  assert.equal((await tool('workspace.read', {}, {scope:''})).status,403)
  const first=done(await tool('claim.reconcile_shadow',{data:example,revision:0,idempotency_key:'new-shadow'}))
  assert.equal(first.revision,1)
  const close=()=>request(post('/app/import',cookie,{revision:1,...example}))
  const result=await close()
  assert.equal(result.status,303,await result.clone().text())
  assert.equal((await request(post('/app/import',cookie,{revision:0,...example}))).status,409)
  const statement=()=>request(new Request(new URL(result.headers.get('location'),origin),{headers:{cookie}}))
  const balance=async()=>Number((await (await statement()).text()).match(/data-cents="(-?\d+)"/)?.[1])
  assert.equal(await balance(),1500)
  const state=()=>doneState(tool)
  const book=(await state()).result
  assert.equal(book.unresolved.length,0)
  const partnerId=book.partners.find(p=>p.name===example.agency).id
  const prepare={id:'close-march',partnerId,mode:'shadow',cutoff:'2026-03-31T23:59:59.000Z'}
  const args={revision:1,data:prepare,idempotency_key:'prepare'}
  await send('/agents/api/pause',{paused:true},{cookie})
  assert.equal(code(await tool('payout.prepare',args)),'agents_paused')
  await send('/agents/api/pause',{paused:false},{cookie})
  const batch=done(await tool('payout.prepare',{...args,idempotency_key:'after-pause'}))
  assert.equal(batch.revision,2)
  const other=await tool('payout.prepare',{revision:2,data:{...prepare,id:'competing'},idempotency_key:'other'})
  assert.ok(code(other)||other.structuredContent?.revision===2)
  assert.equal((await state()).result.batches.length,1)
  const receipt={id:'external-74',batchId:prepare.id,status:'settled',cents:1500,evidence:'finance-journal-74',occurredAt:new Date().toISOString()}
  const reconcile={revision:2,data:receipt,idempotency_key:'receipt'}
  assert.equal(done(await tool('payout.record_receipts',reconcile)).revision,3)
  assert.equal(done(await tool('payout.record_receipts',reconcile)).revision,3)
  const duplicate=await tool('payout.record_receipts',{...reconcile,revision:3,idempotency_key:'new-import'})
  assert.ok(code(duplicate)||duplicate.structuredContent?.revision===3)
  assert.equal(await balance(),0)
  assert.equal((await state()).revision,3)
  sql.exec('UPDATE bs_settings SET stopped=1')
  assert.equal((await tool('workspace.read')).status,401)
})
async function doneState(tool){return done(await tool('workspace.read'))}
