// An exclusion, a correction and a withdrawal can all meet on one sale.
import test from 'node:test'
import assert from 'node:assert/strict'
import { companyStore } from './computer.mjs'
import { autonomousPolicy } from './agent-signing.mjs'
import { approvalViews } from './payout-policy.mjs'
import { commands } from '../src/rattan/commands.ts'
import { emptyBook } from '../src/rattan/model.ts'

const start=Date.parse('2026-01-01T00:00:00Z')
const day=n=>new Date(start+n*86400000).toISOString()
const terms={id:'agency-v1',programme:'Referrals',track:'agency',offering:'studio',effectiveAt:'2026-01-01',
  windowDays:90,holdDays:0,renewalDays:365,rateBps:2000,bounty:0,minimum:0,precedence:'introduction',bountyRefund:'prorate',
  eligibleCustomers:'any',qualification:'paid-sale',payoutSchedule:'monthly',adjustmentRule:'carry-forward',
  promotion:'Use approved materials.',disclosure:'I may earn a commission.'}
const fact=(id,cents,on,more)=>({id,saleId:id,kind:'sale',customer:'ash',offering:'studio',mode:'live',cents,
  occurredAt:day(on),evidence:'billing/'+id,...more})
const member=(id,address)=>({id,name:id,termsId:terms.id,acceptedAt:day(1),evidence:'agreement/'+id,contacts:[{email:address,role:'sales'}]})
const claim=(id,partnerId,actor,on)=>({id,partnerId,actor,customer:'ash',offering:'studio',kind:'introduction',occurredAt:day(on),evidence:'crm/'+id})
const exclude=(id,more)=>({id,claimId:'intro',status:'declined',exclusion:'self_referral',since:day(2),occurredAt:day(150),evidence:'registry/'+id,...more})
const reinstate=(id,reinstates)=>({id,claimId:'intro',status:'acknowledged',reinstates,occurredAt:day(151),evidence:'registry/'+id})
const amend=(...rows)=>({corrections:rows.map(([id,cents])=>({id,cents,reason:'Recorded in error',evidence:'billing/check'}))})

function programme(...facts) {
  const book=emptyBook()
  let hour=0
  const run=(name,data={})=>commands[name](book,data,{actor:'owner@example.test',now:day(200+ ++hour/24),origin:'https://rattan.test',role:'owner'})
  run('programme.publish',terms)
  run('partner.set_membership',member('sage','sage@example.test'))
  run('claim.record',claim('intro','sage','sage@example.test',10))
  run('source.reconcile',{facts})
  const post=(...sales)=>{
    for(const saleId of sales)run('claim.resolve',{saleId})
    return run('commission.reconcile')
  }
  const earned=()=>book.lines.reduce((sum,line)=>sum+line.cents,0)
  return {book,run,post,earned}
}

test('an exclusion, a correction and a withdrawal in any order leave one right commission and one payment',()=>{
  const steps={
    exclude:['claim.record',exclude('E-1')],
    correct:['source.reconcile',amend(['pay-1',100000])],
    withdraw:['claim.record',reinstate('W-1','E-1')],
  }
  for(const order of [['exclude','correct','withdraw'],['correct','exclude','withdraw'],['exclude','withdraw','correct']]) {
    const {book,run,post,earned}=programme(fact('pay-1',120000,20))
    post('pay-1')
    const paid=run('payout.prepare',{id:'first',partnerId:'sage',mode:'live',cutoff:day(200)}).availableToSubmitCents
    assert.equal(paid,24000)
    run('payout.record_receipts',{id:'bank-1',batchId:'first',status:'settled',cents:paid,evidence:'bank/1',
      occurredAt:book.extra['payout.batches'][0].preparedAt})
    let excluded=false, cents=120000
    for(const step of order) {
      // Each call and its posting arrive twice.
      for(let i=0;i<2;i++){run(...steps[step]);post('pay-1')}
      if(step==='correct')cents=100000
      else excluded=step==='exclude'
      assert.equal(earned(),excluded?0:cents/5,order+' after '+step)
      assert.deepEqual(post('pay-1'),{lines:[],issues:[]})
    }
    const next=run('payout.prepare',{id:'next-'+order,partnerId:'sage',mode:'live',cutoff:day(200)})
    assert.equal(next.availableToSubmitCents,0,'the settled USD 240 covers the corrected USD 200')
    const {balances,totals,exceptions}=run('report.run',{mode:'live'})
    assert.deepEqual([balances.settledCents,balances.maturedOutstandingCents],[24000,-4000])
    assert.deepEqual([totals.collectedCents,totals.netCommissionCents,exceptions.length],[100000,20000,0])
  }
})

test('a renewal resolved during an exclusion is named once the claim is reinstated',()=>{
  const {run,post,earned}=programme(fact('pay-1',120000,20),fact('pay-2',50000,60))
  post('pay-1','pay-2')
  assert.equal(earned(),34000)
  run('claim.record',exclude('E-1'))
  assert.deepEqual(run('commission.preview').issues.map(issue=>issue.saleId),['pay-1','pay-2'])
  post('pay-1','pay-2')
  assert.equal(earned(),0)
  run('claim.record',reinstate('W-1','E-1'))
  // Before this check the renewal stayed at zero with no issue.
  assert.deepEqual(post('pay-1').issues.map(issue=>issue.saleId),['pay-2'])
  assert.deepEqual(post('pay-2').issues,[])
  assert.equal(earned(),34000)
})

test('withdrawing the first sale names a later sale whose credit no longer applies',()=>{
  // The introduction reaches pay-2 only as a renewal. Its own window has closed.
  const {run,post,earned}=programme(fact('pay-1',120000,20),fact('pay-2',50000,130))
  post('pay-1','pay-2')
  run('source.reconcile',amend(['pay-1',0]))
  const {issues}=run('commission.reconcile')
  assert.deepEqual(issues.map(issue=>issue.saleId),['pay-2'])
  assert.match(issues[0].reason,/Run claim\.resolve/)
  assert.deepEqual(post('pay-2').issues,[])
  assert.equal(earned(),0)
})

test('withdrawing a dispute and its outcome leaves the sale fully reported',()=>{
  const {run,post,earned}=programme(fact('pay-1',120000,20),
    fact('open-1',120000,30,{saleId:'pay-1',kind:'dispute'}),fact('won-1',120000,40,{saleId:'pay-1',kind:'won'}))
  post('pay-1')
  run('source.reconcile',amend(['open-1',0],['won-1',0]))
  assert.deepEqual(run('commission.reconcile').issues,[])
  const {totals,exceptions}=run('report.run',{mode:'live'})
  assert.deepEqual([earned(),totals.netBasisCents,totals.netCommissionCents,exceptions],[24000,120000,24000,[]])
})

test('the approver sees an exclusion and its withdrawal, and a competing partner sees neither',async t=>{
  const s=await companyStore(t)
  await s.adopt(autonomousPolicy())
  let revision=0
  const attempt=(name,data)=>s.tool(name,{data,revision,idempotency_key:crypto.randomUUID()})
  const call=async(name,data)=>{
    const answer=await attempt(name,data)
    assert.ok(answer.structuredContent,name+' '+JSON.stringify(answer._meta))
    revision=answer.structuredContent.revision??revision
    return answer.structuredContent.result
  }
  await call('programme.publish',terms)
  await call('partner.set_membership',{...member('sage','sage@example.test'),name:'Sage Studio'})
  await call('partner.set_membership',member('briar','briar@example.test'))
  await call('claim.record',claim('intro','sage','sage@example.test',10))
  await call('claim.record',claim('rival','briar','briar@example.test',12))
  await call('source.reconcile',{facts:[fact('pay-1',120000,20)]})
  const dated={occurredAt:day(21)}
  await call('claim.record',exclude('E-1',dated))
  assert.equal((await call('claim.resolve',{saleId:'pay-1'})).claimId,'rival')
  await call('source.reconcile',amend(['pay-1',100000]))
  await call('commission.reconcile',{})
  const view=JSON.stringify(await call('portal.read_partner_view',{partnerId:'briar',role:'sales'}))
  assert.doesNotMatch(view,/sage|intro"|E-1|registry|self.referral|Recorded in error|120000/i)

  const held=autonomousPolicy()
  held.rules=held.rules.filter(rule=>rule.class!=='commitment')
  held.rules.push({id:'ask',class:'commitment',do:'approval',approver:['role:owner'],wait:'PT1H'})
  await s.adopt(held)
  for(const [data,shown] of [[exclude('E-2',dated),'This partner earns nothing on this customer, because it is the partner’s own purchase.'],
    [exclude('E-3',{...dated,exclusion:'existing_opportunity'}),'No partner earns on this customer, because your company already knew it.'],
    [{...reinstate('W-1','E-1'),...dated},'This partner can earn on this customer again. The earlier decision against it is taken back.']]) {
    const pending=await attempt('claim.record',data)
    assert.equal(pending.resultType,'input_required',JSON.stringify(pending))
    const path='/agents/api/approvals/'+pending._meta['com.runeditrun/approval'].id
    const {approval}=await (await s.send(path,undefined,{cookie:s.cookie})).json()
    // The request names the partner and customer, so the owner need not look the IDs up.
    for(const page of await approvalViews(s,approval))for(const text of [shown,'intro','Partner: Sage Studio','Customer: ash'])
      assert.ok(page.includes(text),page)
  }
})
