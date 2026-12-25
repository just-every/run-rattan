import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test} from 'node:test'
import {installation} from './installation.mjs'
import {autonomousPolicy,seconds} from './agent-signing.mjs'
import {datedStore,setClock} from './clock.mjs'
import {example,origin,post} from './close.mjs'

const code=result=>result._meta?.['com.runeditrun/error']?.code??result.error?.data?.code
const done=result=>{
  assert.equal(code(result),undefined)
  return result.structuredContent
}
test('One credited agency, net refund, Pause, competing batches and a replayed receipt',async t=>{
  const {send,adopt,tool,call,cookie,request,sql,env}=await installation(t)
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
  const receipt={id:'external-74',batchId:prepare.id,status:'settled',cents:1000,evidence:'finance-journal-74',occurredAt:new Date().toISOString()}
  const reconcile={revision:3,data:receipt,idempotency_key:'receipt'}
  // A first part is saved and the answer to that save is lost. Nobody is told that it was refused, and the key runs once.
  const part={revision:2,data:{...receipt,id:'external-73',cents:500,evidence:'finance-journal-73'},idempotency_key:'part'}
  const {batch:save}=env.DB
  env.DB.batch=async statements=>{
    const saved=await save(statements)
    if(sql.prepare('SELECT MAX(revision) AS last FROM rattan_revisions').get().last===3){env.DB.batch=save;throw Error('lost')}
    return saved
  }
  for(let calls=0;calls<2;calls++)assert.equal(code(await tool('payout.record_receipts',part)),'execution_failed')
  assert.equal(await balance(),1000)
  assert.equal(done(await tool('payout.record_receipts',reconcile)).revision,4)
  assert.equal(done(await tool('payout.record_receipts',reconcile)).revision,4)
  const duplicate=await tool('payout.record_receipts',{...reconcile,revision:4,idempotency_key:'new-import'})
  assert.ok(code(duplicate)||duplicate.structuredContent?.revision===4)
  assert.equal(await balance(),0)
  assert.equal((await state()).revision,4)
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

test('The owner reads every partner rule on the page that asks to publish it',async t=>{
  const {send,adopt,tool,cookie}=await installation(t)
  const {heldPolicy}=await import('./agent-signing.mjs')
  await adopt(heldPolicy())
  const args={revision:0,idempotency_key:'rules',data:{
    id:'partners-25',programme:'partners',track:'affiliate',offering:'software',effectiveAt:'2025-10-01',
    windowDays:60,holdDays:30,renewalDays:364,rateBps:2500,bounty:0,minimum:5000,
    disclosure:'I earn a commission.',precedence:'code',bountyRefund:'full',
    eligibleCustomers:'new',qualification:'paid-sale',payoutSchedule:'monthly',
    adjustmentRule:'carry-forward',promotion:'No ads on our name.',
  }}
  const pending=await tool('programme.publish',args)
  const path='/agents/api/approvals/'+encodeURIComponent(pending._meta['com.runeditrun/approval'].id)
  const {approval}=await (await send(path,undefined,{cookie})).json()
  const page=await (await send(path.replace('/api',''),undefined,{cookie})).text()
  for(const rule of ['Partners earn 25% of what the customer pays, after discounts and refunds and without tax',
    'On the first payment and those in the 364 days after it','New customers only','A click or introduction counts for 60 days',
    'If two partners claim one customer, a code used at checkout wins','Commission is held for 30 days after each payment',
    'Smallest payout: USD 50.00','What partners must tell people: I earn a commission.','How they may promote it: No ads on our name.',
    'Programme partners, in force from 2025-10-01'])assert.ok(page.includes(rule),rule)
  assert.equal((await send(path+'/approve',{revision:approval.revision,summary_sha256:approval.summary_sha256},{cookie})).ok,true)
  assert.equal(done(await tool('programme.publish',args,{},undefined,pending.requestState)).revision,1)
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

// A held request belongs to the person who decides it, not to the key that asked.
async function asking(t){
  setClock(t,'2031-03-03T09:00:00Z')
  const dir=mkdtempSync(join(tmpdir(),'rattan-wait-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const s=await installation(t,join(dir,'store'),process.env.RATTAN_BUILT_WORKER==='1'?datedStore:undefined)
  const policy=autonomousPolicy()
  policy.rules.push({id:'ask',class:'sensitive',do:'approval',approver:['role:owner'],wait:'P30D'})
  let number=0,current
  // Withdrawals accumulate: a later signed policy may not drop one.
  const revoked={agents:[],consents:[]}
  const adopt=async next=>{await s.adopt(next,{revoked});current=next;number++}
  // The company renews its signed policy while nothing in it changes.
  const renew=()=>s.adopt(current,{revoked,revision:number,seq:number})
  await adopt(policy)
  const db=s.env.DB, owner={cookie:s.cookie}
  await db.prepare('UPDATE oa_sessions SET expires_at=?').bind(Number.MAX_SAFE_INTEGER).run()
  const later=ms=>setClock(t,new Date(Date.now()+ms).toISOString())
  const revision=async()=>(await db.prepare('SELECT COUNT(*) AS n FROM rattan_revisions').first()).n
  const hold=async(id,claims)=>{
    const args={data:{id,proposal:'Check referral terms'},revision:await revision(),idempotency_key:id}
    const pending=await s.tool('draft.save',args,claims)
    const held=pending._meta?.['com.runeditrun/approval']
    assert.ok(held,code(pending))
    assert.ok(Date.parse(held.expires_at)-Date.now()>29.9*DAY)
    const path='/agents/api/approvals/'+held.id
    const {approval}=await (await s.send(path,undefined,owner)).json()
    const decide=async(action='approve')=>(await s.send(path+'/'+action,{revision:approval.revision,summary_sha256:approval.summary_sha256},owner)).json()
    // A later key, with its own consent, repeats the same idempotency key.
    const collect=()=>s.tool('draft.save',args,{consent:'later'})
    const state=async()=>(await db.prepare('SELECT state FROM agent_door_approvals WHERE id=?').bind(held.id).first()).state
    return {id:held.id,decide,collect,state}
  }
  return {s,policy,owner,adopt,renew,revoked,later,revision,hold}
}
const DAY=86400000

test('A late or repeated yes within 30 days saves once; after 31 days the request has expired',async t=>{
  const {policy,adopt,renew,later,revision,hold}=await asking(t)
  const unrelated={...policy,rules:[...policy.rules,{id:'money',class:'money',do:'blocked'}]}
  const waits=[['minutes',DAY/240,renew],['a-day',DAY*25/24,()=>adopt(unrelated)],['29-days',DAY*29,renew]]
  for(const [index,[id,wait,refresh]] of waits.entries()){
    const request=await hold(id)
    later(wait)
    // Without a current company policy a yes is not taken and the request keeps waiting.
    assert.equal((await request.decide()).code,'policy_unavailable')
    assert.equal(await request.state(),'pending')
    await refresh()
    assert.equal((await request.collect())._meta['com.runeditrun/approval'].id,request.id)
    assert.equal((await request.decide()).approval.state,'executed')
    assert.equal((await request.decide()).approval.state,'executed')
    const receipt=done(await request.collect())
    assert.equal(receipt.revision,index+1)
    assert.deepEqual(done(await request.collect()),receipt)
    assert.equal(await revision(),index+1)
  }
  const expired=await hold('31-days')
  later(DAY*31)
  await renew()
  assert.equal((await expired.decide()).code,'approval_expired')
  assert.equal(code(await expired.collect()),'approval_expired')
  assert.equal(await revision(),3)
})

test('A day-long company key is advertised and ends when a newer policy is adopted',async t=>{
  const {s,policy,adopt,later}=await asking(t)
  const metadata=await (await s.send('/.well-known/oauth-protected-resource/mcp')).json()
  assert.equal(metadata.bearer_max_lifetime_seconds,86400)
  later(DAY)
  await adopt(policy)
  later(DAY/24)
  await adopt(policy)
  later(60000)
  const exp=seconds()+86400
  assert.equal((await s.tool('workspace.revision',{},{exp:exp+1})).status,401)
  const long=await s.authorize({exp})
  const read=()=>long('tools/call',{name:'rattan.workspace.revision',arguments:{}})
  assert.equal(done(await read()).revision,0)
  later(60000)
  await adopt(policy)
  assert.equal((await read()).status,401)
})

test('No, a revoked key, consent or agent, a forbidding policy, Pause and unpairing each end a waiting request',async t=>{
  const {s,policy,owner,adopt,renew,revoked,later,revision,hold}=await asking(t)
  const next=async(id,claims)=>{
    const request=await hold(id,claims)
    later(DAY)
    await renew()
    return request
  }
  const refused=async request=>{
    assert.notEqual(await request.state(),'pending')
    const answer=await request.decide()
    assert.notEqual(answer.approval?.state,'executed')
    assert.equal(await revision(),0)
  }
  const no=await next('no')
  assert.equal((await no.decide('reject')).approval.state,'rejected')
  await refused(no)
  assert.equal(code(await no.collect()),'approval_rejected')
  // The key is revoked a day after it ended on its own.
  const jti=crypto.randomUUID(),exp=seconds()+300
  const key=await next('key',{jti,exp})
  assert.equal((await s.revokeAccess({jti,exp})).status,200)
  await refused(key)
  const consent=await next('consent',{consent:'withdrawn'})
  revoked.consents.push('withdrawn')
  await adopt(policy)
  await refused(consent)
  const agent=await next('agent',{act:{sub:'retired-agent',name:'Retired',specialist:'partnerships'}})
  revoked.agents.push('retired-agent')
  await adopt(policy)
  await refused(agent)
  const forbidden=await next('forbidden')
  await adopt({...policy,rules:[...policy.rules,{id:'no',class:'sensitive',do:'blocked'}]})
  assert.equal((await forbidden.decide()).approval.code,'policy_blocked')
  await refused(forbidden)
  await adopt(policy)
  const paused=await next('pause')
  await s.send('/agents/api/pause',{paused:true},owner)
  await s.send('/agents/api/pause',{paused:false},owner)
  await refused(paused)
  const unpaired=await next('unpair')
  await s.roster(null,true)
  assert.equal(await unpaired.state(),'refused')
  await refused(unpaired)
})
