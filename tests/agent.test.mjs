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
  const preview=await (await request(new Request(new URL(result.headers.get('location')+'&preview=1',origin),{headers:{cookie}}))).text()
  assert.ok(preview.includes(example.sale)&&preview.includes(example.refund))
  assert.ok(!preview.includes(example.affiliate)&&!preview.includes(example.code))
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
  assert.equal(batch.result.cents,1500)
  assert.equal(batch.result.availableToSubmitCents,0)
  const report=done(await tool('payout.export',{revision:2,data:{id:prepare.id},idempotency_key:'statement'}))
  assert.equal(report.result.availableToSubmitCents,0)
  assert.equal(report.result.outstandingCents,1500)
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

test('A blocked correction has no effect and the existing held policy resumes only its authorised call',async t=>{
  const {send,adopt,tool,cookie,sql}=await installation(t)
  const policy=autonomousPolicy()
  policy.rules.push({id:'protected-records',class:'sensitive',do:'blocked'})
  await adopt(policy)
  const args={data:example,revision:0,idempotency_key:'held-close'}
  const freshness=async()=>done(await tool('workspace.revision'))
  assert.deepEqual(await freshness(),{revision:0,result:{}})
  const changes=()=>sql.prepare('SELECT COUNT(*) AS n FROM rattan_revisions').get().n
  assert.equal(code(await tool('claim.reconcile_shadow',args)),'policy_blocked')
  assert.equal(changes(),0)
  const {heldPolicy}=await import('./agent-signing.mjs')
  await adopt(heldPolicy())
  const pending=await tool('claim.reconcile_shadow',args)
  assert.equal(code(pending),undefined)
  assert.deepEqual(await freshness(),{revision:0,result:{}})
  const approvalId=pending._meta['com.runeditrun/approval'].id
  const path='/agents/api/approvals/'+encodeURIComponent(approvalId)
  const {approval}=await (await send(path,undefined,{cookie})).json()
  assert.equal(changes(),0)
  assert.equal((await send(path+'/approve',{revision:approval.revision,summary_sha256:approval.summary_sha256},{cookie})).ok,true)
  const completed=done(await tool('claim.reconcile_shadow',args,{},undefined,pending.requestState))
  assert.equal(completed.revision,1)
  assert.deepEqual(await freshness(),{revision:1,result:{}})
  assert.equal(changes(),1)
})

test('A changed promotion rule at the company service stops a prepared dispatch',async t=>{
  const {env,adopt,tool}=await installation(t)
  await adopt(autonomousPolicy())
  let revision=0
  async function write(name,data){
    const operation=done(await tool(name,{data,revision,idempotency_key:crypto.randomUUID()}))
    revision=operation.revision
    return operation.result
  }
  await write('programme.publish',{
    id:'us',programme:'partners',track:'affiliate',offering:'pro',effectiveAt:'2026-01-01',
    windowDays:30,holdDays:14,renewalDays:0,rateBps:0,bounty:2500,minimum:5000,
    disclosure:'I may earn a commission from this link.',precedence:'code',bountyRefund:'full',
    eligibleCustomers:'new',qualification:'paid-sale',payoutSchedule:'monthly',
    adjustmentRule:'carry-forward',promotion:'Use the published product facts.',
  })
  await write('partner.set_membership',{id:'partner',name:'Stella Media',termsId:'us',
    acceptedAt:'2026-02-04T12:00:00Z',evidence:'agreement/5',ownerEmail:'lead@example.test',
    contacts:[{email:'sales@example.test',role:'sales'}]})
  const plan={id:'promo',revision:'r1',partnerId:'partner',kind:'promotion',disposition:'allowed',
    channel:'listing',authorityEvidence:'terms-v1',purpose:'List the product',audience:['subscribers'],
    dueAt:'2030-01-01T00:00:00Z',validUntil:'2030-02-01T00:00:00Z',proof:'delivery',factIds:[],materialIds:['pro-kit']}
  const materials=[{id:'pro-kit',termsId:'us',url:'https://partner.example.test/pro-kit',
    facts:['Pro annual'],evidence:'catalogue/5',validUntil:plan.validUntil}]
  env.RATTAN_ACTIONS={fetch:async req=>{
    assert.equal(new URL(req.url).pathname,'/cases/promo')
    return Response.json({plan,materials,evidence:[]})
  }}
  const subject={caseId:'promo'}
  await write('handoff.sync',subject)
  assert.equal((await write('handoff.prepare',subject)).state,'prepared')
  Object.assign(plan,{revision:'r2',authorityEvidence:'terms-v2',disposition:'banned',reason:'No promotions'})
  const stale=await tool('handoff.assign',{data:{...subject,revision:'r1',attemptId:'try-1'},revision,idempotency_key:'dispatch'})
  assert.equal(code(stale),'invalid_arguments')
  await write('handoff.sync',subject)
  assert.equal((await write('handoff.prepare',subject)).state,'skipped')
  assert.equal((await write('handoff.assign',{...subject,revision:'r2',attemptId:'try-2'})).dispatch,null)
})

test('A write with details outside data is refused before the owner is asked and the corrected call keeps its key',async t=>{
  const {adopt,tool}=await installation(t)
  const {heldPolicy}=await import('./agent-signing.mjs')
  await adopt(heldPolicy())
  const draft={id:'studio',proposal:'Trial rate for studios'}
  const args={data:draft,revision:0,idempotency_key:'proposal'}
  const misplaced=await tool('draft.save',{...args,assumptions:'Rate undecided'})
  assert.equal(code(misplaced),'undeclared_arguments')
  const {arguments:unused,accepts}=misplaced._meta['com.runeditrun/error']
  assert.deepEqual([unused,accepts],[['assumptions'],['data','revision','idempotency_key']])
  assert.equal(misplaced._meta['com.runeditrun/approval'],undefined)
  await adopt(autonomousPolicy())
  assert.equal(done(await tool('workspace.revision')).revision,0)
  const saved=done(await tool('draft.save',{...args,data:{...draft,assumptions:'Rate undecided'}}))
  assert.equal(saved.revision,1)
  const page=await tool('report.pipeline',{data:{end:'2026-03-31',limit:500}})
  assert.deepEqual(page._meta['com.runeditrun/error'].problems.map(({field,reason})=>[field,reason]),
    [['data.start','missing'],['data.limit','invalid']])
})
