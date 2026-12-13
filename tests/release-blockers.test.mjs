import assert from 'node:assert/strict'
import {test} from 'node:test'
import {installation} from './installation.mjs'
import {member,prepareOffer} from './recipient.mjs'
import {autonomousPolicy} from './agent-signing.mjs'
import {example,origin,post} from './close.mjs'

const refusal=reply=>reply._meta?.['com.runeditrun/error']?.code

async function fixture(t) {
  const state=await installation(t)
  await state.adopt(autonomousPolicy())
  let active=state
  let revision=0
  const call=async (name,data)=>{
    const reply=await active.tool(name,{data,revision,idempotency_key:crypto.randomUUID()})
    if(reply.structuredContent)revision=reply.structuredContent.revision
    return reply
  }
  const done=async (name,data)=>{
    const reply=await call(name,data)
    assert.ok(reply.structuredContent,JSON.stringify(reply))
    return reply.structuredContent.result
  }
  const terms={id:'agency-v1',programme:'Referrals',track:'agency',offering:'Annual',
    effectiveAt:'2026-01-01',windowDays:90,holdDays:0,renewalDays:0,rateBps:2000,bounty:0,minimum:0,
    disclosure:'We may earn a commission.',precedence:'introduction',bountyRefund:'full',
    eligibleCustomers:'new',qualification:'paid-sale',payoutSchedule:'monthly',
    adjustmentRule:'carry-forward',promotion:'Use current programme facts.'}
  await done('programme.publish',terms)
  for(const [partnerId,day] of [['alpha','02'],['beta','03']]){
    const actor=partnerId+'@example.test'
    await done('partner.set_membership',{id:partnerId,name:partnerId,termsId:terms.id,
      acceptedAt:'2026-02-01T12:00:00Z',evidence:'agreement-'+partnerId,contacts:[{email:actor,role:'sales'}]})
    await done('claim.record',{id:'claim-'+partnerId,partnerId,customer:'account-1',offering:'Annual',
      kind:'introduction',occurredAt:'2026-02-'+day+'T12:15:00Z',actor,evidence:'crm-'+partnerId})
  }
  const sale={id:'collection-1',saleId:'collection-1',kind:'sale',mode:'live',customer:'account-1',offering:'Annual',
    cents:10000,occurredAt:'2026-02-10T12:15:00Z',evidence:'finance-sale'}
  const prepare=(id,partnerId)=>done('payout.prepare',{id,partnerId,mode:'live',cutoff:'2026-03-01'})
  const refund=cents=>done('source.reconcile',{facts:[{...sale,id:'refund-1',kind:'refund',cents,
    occurredAt:'2026-02-11T12:15:00Z',evidence:'finance-refund'}]})
  await done('source.reconcile',{facts:[sale]})
  assert.equal((await done('claim.resolve',{saleId:sale.id})).claimId,'claim-alpha')
  await done('commission.reconcile',{})
  const original=await prepare('A','alpha')
  assert.equal(original.availableToSubmitCents,2000)
  const receipt=(id,cents,extra={})=>({id,batchId:'A',status:'settled',cents,evidence:'wire-'+id,
    occurredAt:new Date().toISOString(),...extra})
  const archive=sql=>sql.prepare('SELECT * FROM rattan_revisions ORDER BY revision').all()
  const restore=async()=>{
    const copy=await installation(t)
    await copy.adopt(autonomousPolicy())
    const insert=copy.sql.prepare('INSERT INTO rattan_revisions VALUES(?,?,?,?,?)')
    for(const row of archive(state.sql))insert.run(...Object.values(row))
    active=copy
    return copy
  }
  return {state,done,call,sale,original,prepare,refund,receipt,restore,archive}
}

test('a correction cannot pay a second partner against a reserved collection',async t=>{
  await Promise.all([{name:'refunded collection',refund:2500},{name:'unknown transfer',refund:0}].map(scenario=>
    t.test(scenario.name,async test=>{
      const {done,sale,prepare,refund,receipt}=await fixture(test)
      if(scenario.refund)await refund(scenario.refund)
      else await done('payout.record_receipts',receipt('original',2000,{status:'unknown'}))
      await done('claim.resolve',{saleId:sale.id,claimId:'claim-beta',evidenceId:'claim-beta'})
      await done('commission.reconcile',{})
      const before=await prepare('B','beta')
      assert.equal((await done('payout.record_receipts',receipt('late',2000,scenario.refund?{}:{evidence:'wire-original'}))).settledCents,2000)
      const after=await done('payout.export',{id:'B'})
      assert.deepEqual([before.availableToSubmitCents,after.availableToSubmitCents],[0,0])
    }),
  ))
})

test('distinct earlier finance evidence is credited once after a later receipt and after restore',async t=>{
  const {state,done,call,prepare,original,refund,receipt,restore,archive}=await fixture(t)
  await refund(4000)
  await done('commission.reconcile',{})
  const early=receipt('earlier',500,{occurredAt:original.preparedAt})
  const later=receipt('later',700)
  assert.ok(later.occurredAt>early.occurredAt)
  await done('payout.record_receipts',later)
  const corrected=await done('payout.record_receipts',early)
  assert.equal(corrected.settledCents,1200)
  assert.equal(corrected.availableToSubmitCents,0)
  assert.equal(refusal(await call('payout.record_receipts',{...early,id:'duplicate'})),'invalid_arguments')
  assert.equal(refusal(await call('payout.record_receipts',{...early,cents:501})),'invalid_arguments')
  const next=await prepare('remainder','alpha')
  assert.equal(next.availableToSubmitCents,0)
  const copy=await restore()
  assert.equal((await done('payout.record_receipts',early)).settledCents,1200)
  assert.equal((await done('payout.export',{id:'A'})).receipts.length,2)
  assert.equal((await prepare('remainder','alpha')).availableToSubmitCents,0)
  assert.deepEqual(archive(copy.sql),archive(state.sql))
})

test('an unchanged pending offer exposes no installation counter in MCP or the native form',async t=>{
  const state=await installation(t)
  await state.adopt(autonomousPolicy())
  const person=await member(state,'stella')
  const {revision,offer,url}=await prepareOffer(state)
  const {tool,request}=state
  const read=()=>tool('partner.read',{data:{inviteId:offer.id}},person.token)
  const form=async()=>{
    const html=await (await request(new Request(url,{headers:{cookie:person.cookie}}))).text()
    return html.match(/name="revision" value="([^"]+)"/)?.[1]
  }
  const before=(await read()).structuredContent
  const native=await form()
  assert.ok(native)
  assert.ok((await tool('claim.reconcile_shadow',{data:example,revision,idempotency_key:'unrelated'})).structuredContent)
  assert.deepEqual([(await read()).structuredContent,await form()],[before,native])
  const path=new URL(url)
  assert.equal((await request(post(path.pathname+path.search,person.cookie,{
    revision:native,termsId:offer.termsId,
  }))).status,303)
})
