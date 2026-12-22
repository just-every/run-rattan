import test from 'node:test'
import assert from 'node:assert/strict'
import { companyStore } from './computer.mjs'
import { autonomousPolicy } from './agent-signing.mjs'

const ago=days=>new Date(Date.now()-days*86400000).toISOString()
const terms={id:'agency-v1',programme:'Referrals',track:'agency',offering:'studio',effectiveAt:'2026-01-01',
  windowDays:90,holdDays:0,renewalDays:365,rateBps:2000,bounty:0,minimum:0,precedence:'introduction',bountyRefund:'prorate',
  eligibleCustomers:'any',qualification:'paid-sale',payoutSchedule:'monthly',adjustmentRule:'carry-forward',
  promotion:'Use approved materials.',disclosure:'I may earn a commission.'}
const fact=(id,cents,days,more)=>({id,saleId:id,kind:'sale',customer:'ash',offering:'studio',mode:'live',cents,
  occurredAt:ago(days),evidence:'billing/'+id,...more})

test('An agent carrying a week of payments repairs its own mistakes and matches both totals',async t=>{
  const s=await companyStore(t)
  await s.adopt(autonomousPolicy())
  let revision=0,key=0
  const call=async(name,data,write=true)=>{
    const answer=await s.tool(name,write?{data,revision,idempotency_key:'carry-'+(++key)}:{data})
    if(answer.isError)return answer._meta['com.runeditrun/error']
    if(typeof answer.structuredContent.revision==='number')revision=answer.structuredContent.revision
    return answer.structuredContent.result
  }
  const totals=async()=>(await call('source.inspect',{},false)).totals.map(row=>[row.kind,row.count,row.cents])
  const report=async()=>{
    const {totals:sum,exceptions}=await call('report.run',{mode:'live'},false)
    return [sum.saleCount,sum.collectedCents,sum.netBasisCents,sum.netCommissionCents,exceptions.length]
  }
  await call('programme.publish',terms)
  await call('partner.set_membership',{id:'sage',name:'Sage Agency',termsId:terms.id,acceptedAt:ago(60),evidence:'agreement/sage',
    contacts:[{email:'sage@example.test',role:'sales'}]})
  await call('claim.record',{id:'intro',partnerId:'sage',actor:'sage@example.test',customer:'ash',offering:'studio',
    kind:'introduction',occurredAt:ago(30),evidence:'crm/intro'})

  // The first payment goes in with its tax and is settled at that amount.
  const first=fact('pay-1',132000,5)
  assert.equal((await call('source.reconcile',{facts:[first]})).notices,undefined)
  await call('claim.resolve',{saleId:'pay-1'})
  assert.equal((await call('commission.reconcile',{})).lines[0].cents,26400)
  await call('payout.prepare',{id:'early',partnerId:'sage',mode:'live',cutoff:ago(0)})
  const settled=await call('payout.record_receipts',{id:'bank-1',batchId:'early',status:'settled',cents:26400,evidence:'bank/1',occurredAt:new Date().toISOString()})
  assert.equal(settled.code,undefined,JSON.stringify(settled))

  // The same payment arrives again under its invoice id. The answer names the pair.
  const again=await call('source.reconcile',{facts:[fact('invoice-1',120000,4.9)]})
  assert.deepEqual(again.notices.map(n=>[n.code,n.saleIds]),[['possible_duplicate',['pay-1']]])
  await call('commission.reconcile',{})

  const conflict=await call('source.reconcile',{facts:[{...first,cents:120000}]})
  assert.equal(conflict.code,'invalid_arguments')
  assert.match(conflict.reason,/data\.corrections/)
  const evidence='billing/invoice-1'
  assert.match((await call('source.reconcile',{corrections:[{id:'pay-1',cents:120000,evidence}]})).reason,/correction reason/)
  assert.equal((await call('source.reconcile',{corrections:[
    {id:'pay-1',cents:120000,reason:'Tax was included',evidence},
    {id:'invoice-1',cents:0,reason:'Same payment as pay-1',evidence}]})).corrected,2)
  const repaired=await call('commission.reconcile',{})
  assert.deepEqual(repaired.lines.map(l=>[l.saleId,l.basis,l.cents]).sort(),[['invoice-1',-120000,-24000],['pay-1',-12000,-2400]])
  assert.deepEqual(repaired.issues,[])
  assert.deepEqual(await report(),[1,120000,120000,24000,0])
  const {balances}=await call('report.run',{mode:'live'},false)
  assert.equal(balances.settledCents,26400,'a correction never rewrites what was paid')

  // An upgrade recorded under its plan name earns nothing, and the answer says why.
  const wrong=await call('source.reconcile',{facts:[fact('pay-2',50000,3,{offering:'studio-plus'})]})
  assert.deepEqual(wrong.notices.map(n=>[n.code,n.offerings]),[['offering_without_terms',['studio']]])
  await call('source.reconcile',{corrections:[{id:'pay-2',cents:0,reason:'Recorded under the plan name',evidence:'billing/pay-2'}],
    facts:[fact('pay-2/studio',50000,3)]})
  await call('claim.resolve',{saleId:'pay-2/studio'})
  const refund=fact('refund-1',30000,1,{saleId:'pay-1',kind:'refund'})
  await call('source.reconcile',{facts:[refund,fact('direct-1',70000,2,{customer:'dogwood'})]})
  assert.match((await call('source.reconcile',{corrections:[{id:'pay-1',cents:0,reason:'Wrong',evidence}]})).reason,/exceed its sale/)
  assert.deepEqual((await call('commission.reconcile',{})).lines.map(l=>l.cents).sort((a,b)=>a-b),[-6000,10000])
  assert.deepEqual((await call('commission.reconcile',{})).lines,[])

  // Every collection counts here, including the direct customer no partner earned.
  assert.deepEqual(await totals(),[['sale',3,240000],['refund',1,30000]])
  assert.deepEqual((await report()).slice(0,4),[2,170000,140000,28000])
  const {mappedReceipts}=await call('source.inspect',{},false)
  const history=mappedReceipts.items.find(row=>row.fact.id==='pay-1').corrections
  assert.deepEqual(history.map(row=>[row.fromCents,row.cents,row.reason]),[[132000,120000,'Tax was included']])

  // A correction counts towards the company's money limit like any other billing record.
  const limited=autonomousPolicy()
  limited.rules.push({id:'over',class:'money',do:'blocked'},
    {id:'within',class:'money',seed:'rattan',do:'autonomous',max:{amount:20000,currency:'USD'}})
  await s.adopt(limited)
  const raised=await call('source.reconcile',{corrections:[{id:'direct-1',cents:5000000,reason:'Wrong',evidence}]})
  assert.equal(raised.code,'policy_blocked')
  assert.deepEqual(await totals(),[['sale',3,240000],['refund',1,30000]])
})
