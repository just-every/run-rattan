import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installation } from './installation.mjs'
import { member, prepareOffer, offerFormRevision } from './recipient.mjs'
import { autonomousPolicy } from './agent-signing.mjs'
import { origin, post } from './close.mjs'

const errorCode = result => result._meta?.['com.runeditrun/error']?.code

test('the signed door keeps a stale payable batch reserved and credits late evidence once after restore', async t => {
  const state = await installation(t)
  await state.adopt(autonomousPolicy())
  const person = await member(state, 'stella')
  const {offer, url, revision: offerRevision} = await prepareOffer(state, {holdDays:0, minimum:0})
  const path = new URL(url)
  assert.equal((await state.request(post(path.pathname+path.search, person.cookie, {
    termsId:offer.termsId, revision:await offerFormRevision(state,person.cookie,url),
  }))).status, 303)

  let revision = offerRevision+1
  let current = state
  async function call(name,data,idempotency_key=crypto.randomUUID()) {
    const reply = await current.tool(name, {data,revision,idempotency_key})
    if (reply.structuredContent) revision = reply.structuredContent.revision
    return reply
  }
  async function done(name,data,id) {
    const reply = await call(name,data,id)
    assert.ok(reply.structuredContent, JSON.stringify(reply))
    return reply.structuredContent.result
  }
  const memberBook=()=>state.tool('partner.read',{data:{partnerId:offer.partnerId}},person.token)
  const scopeRevision=(await memberBook()).structuredContent.revision
  const intro={
    id:'known-introduction',partnerId:offer.partnerId,customer:'account-1',offering:'Annual',
    kind:'introduction',occurredAt:new Date().toISOString(),actor:person.token.email,evidence:'CRM record 1',
  }
  const submission={data:intro,revision:scopeRevision,idempotency_key:'intro'}
  const submit=(args)=>state.tool('claim.record',args,person.token)
  const accepted=await submit(submission)
  assert.ok(accepted.structuredContent)
  assert.notEqual(accepted.structuredContent.revision,scopeRevision)
  assert.deepEqual((await submit(submission)).structuredContent,accepted.structuredContent)
  assert.equal(errorCode(await submit({...submission,data:{...intro,id:'racing-claim'},idempotency_key:'stale'})),'revision_conflict')
  revision++
  const sale = {id:'collection',saleId:'collection',mode:'live',customer:'account-1',offering:'Annual',
    kind:'sale',cents:10000,occurredAt:new Date().toISOString(),evidence:'Finance collection 1'}
  await done('source.reconcile',{facts:[sale]})
  await done('claim.resolve',{saleId:sale.id})
  await done('commission.reconcile',{})
  const batch = {id:'original',partnerId:offer.partnerId,mode:'live',cutoff:new Date().toISOString()}
  assert.equal((await done('payout.prepare',batch)).availableToSubmitCents,2000)
  await done('payout.export',{id:batch.id})

  const refund = {...sale,id:'refund',kind:'refund',cents:2500,evidence:'Finance refund 1'}
  await done('source.reconcile',{facts:[refund]})
  const receipt = {id:'first-event',batchId:batch.id,status:'settled',cents:1500,evidence:'wire-1',occurredAt:new Date().toISOString()}
  assert.equal((await done('payout.export',{id:batch.id})).availableToSubmitCents,0)
  await done('commission.reconcile',{})
  const replacement = {...batch,id:'replacement',cutoff:new Date().toISOString()}
  assert.equal(errorCode(await call('payout.prepare',replacement)),'invalid_arguments')
  assert.equal((await done('payout.record_receipts',receipt)).settledCents,1500)
  assert.equal(errorCode(await call('payout.record_receipts',{...receipt,id:'another-id',cents:500})),'invalid_arguments')
  const completed = {...receipt,id:'last-event',cents:500,evidence:'wire-2'}
  assert.equal((await done('payout.record_receipts',completed)).settledCents,2000)
  const next = await done('payout.prepare',replacement)
  assert.equal(next.availableToSubmitCents,0)
  assert.equal(next.withheld.find(row=>row.factId===refund.id)?.remainingCents,-500)
  assert.equal(errorCode(await call('payout.record_receipts',{...receipt,cents:1})),'invalid_arguments')
  assert.equal(errorCode(await call('payout.record_receipts',{...receipt,batchId:replacement.id,id:'foreign'})),'invalid_arguments')

  const restored = await installation(t)
  await restored.adopt(autonomousPolicy())
  const read = sql => sql.prepare('SELECT * FROM rattan_revisions ORDER BY revision').all()
  const insert = restored.sql.prepare('INSERT INTO rattan_revisions VALUES(?,?,?,?,?)')
  for (const row of read(state.sql)) insert.run(...Object.values(row))
  current = restored
  assert.equal((await done('payout.record_receipts',receipt)).settledCents,2000)
  const observed = await done('payout.export',{id:batch.id})
  assert.equal(observed.receipts.length,2)
  assert.equal((await done('payout.prepare',replacement)).availableToSubmitCents,0)
  assert.deepEqual(read(restored.sql),read(state.sql))
  const page = await restored.request(new Request(origin+'/app?partner='+offer.partnerId,{headers:{cookie:restored.cookie}}))
  assert.match(await page.text(),/data-cents="-500"/)
})
