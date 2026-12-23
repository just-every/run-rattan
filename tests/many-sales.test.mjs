// One owner approval can cover many sales. The rule still decides each sale.
import test from 'node:test'
import assert from 'node:assert/strict'
import { companyStore } from './computer.mjs'
import { autonomousPolicy } from './agent-signing.mjs'
import { approvalViews } from './payout-policy.mjs'
import { savedBook } from './saved.mjs'

const terms={id:'creator-v1',programme:'Creators',track:'affiliate',offering:'Annual',effectiveAt:'2026-01-01',
  windowDays:30,holdDays:0,renewalDays:0,rateBps:1000,bounty:0,minimum:0,precedence:'code',bountyRefund:'prorate',
  eligibleCustomers:'any',qualification:'paid-sale',payoutSchedule:'monthly',adjustmentRule:'carry-forward',
  promotion:'Use approved materials.',disclosure:'I may earn a commission.'}
const target='https://shop.example/annual?ref=stella'
const ids=['pay-1','pay-2','pay-3']
const error=reply=>reply._meta?.['com.runeditrun/error']

async function weekOfSales(t) {
  const s=await companyStore(t)
  await s.adopt(autonomousPolicy())
  let revision=0
  const attempt=(name,data,key=crypto.randomUUID())=>s.tool(name,{data,revision,idempotency_key:key})
  const call=async(name,data)=>{
    const answer=await attempt(name,data)
    assert.ok(answer.structuredContent,name+' '+JSON.stringify(answer._meta))
    revision=answer.structuredContent.revision??revision
    return answer.structuredContent.result
  }
  await call('programme.publish',terms)
  await call('partner.set_membership',{id:'stella',name:'Stella Media',termsId:terms.id,acceptedAt:'2026-01-02T00:00:00Z',
    evidence:'agreement/stella',contacts:[{email:'stella@example.test',role:'finance'}]})
  await call('tracking.observe',{kind:'destination',url:target,evidence:'site/annual'})
  const link=await call('tracking.issue',{partnerId:'stella',url:target,requestId:'link-1',
    expiresAt:new Date(Date.now()+30*86400000).toISOString()})
  await call('tracking.observe',{kind:'code',code:'STELLA10',evidence:'shop/codes'})
  await call('tracking.map_code',{id:link.id,code:'STELLA10'})
  await new Promise(done=>setTimeout(done,15))
  const occurredAt=new Date().toISOString()
  await call('source.reconcile',{facts:ids.map((id,index)=>({id,saleId:id,kind:'sale',customer:'customer-'+(index+1),
    offering:'Annual',occurredAt,mode:'live',cents:(index+1)*10000,evidence:'bank/'+id}))})
  for(const id of ids)await call('tracking.observe',{kind:'checkout',id:'checkout-'+id,saleId:id,code:'STELLA10',occurredAt,evidence:'shop/'+id})
  const ask=async()=>{
    const policy=autonomousPolicy()
    policy.rules=[{id:'ask',class:'money',do:'approval',approver:['role:owner'],wait:'PT1H'},...policy.rules]
    await s.adopt(policy)
  }
  // The owner reads the request on the page, says yes, and the agent collects the answer.
  const approved=async(name,data)=>{
    const input={data,revision,idempotency_key:crypto.randomUUID()}
    const pending=await s.tool(name,input)
    assert.equal(pending.resultType,'input_required',JSON.stringify(pending))
    const path='/agents/api/approvals/'+pending._meta['com.runeditrun/approval'].id
    const {approval}=await (await s.send(path,undefined,{cookie:s.cookie})).json()
    const pages=await approvalViews(s,approval)
    const yes=await s.send(path+'/approve',{revision:approval.revision,summary_sha256:approval.summary_sha256},{cookie:s.cookie})
    assert.equal(yes.status,200)
    const answer=await s.tool(name,input,{},undefined,pending.requestState)
    assert.ok(answer.structuredContent,JSON.stringify(answer._meta))
    revision=answer.structuredContent.revision
    return {items:approval.summary.items,lines:approval.summary.text?.split('\n'),pages,result:answer.structuredContent.result}
  }
  const book=()=>savedBook(s.env.DB)
  return {s,call,attempt,ask,approved,book}
}

test('one approval credits a list of sales, stops the wrong one and shows every sum first',async t=>{
  const {ask,approved,book}=await weekOfSales(t)
  await ask()
  const matched=await approved('tracking.inspect',{saleIds:ids})
  assert.deepEqual(matched.result.sales.map(row=>[row.saleId,row.status]),ids.map(id=>[id,'attributed']))
  assert.deepEqual(matched.result.refused,[])
  assert.equal(matched.items[1],'3 sales, USD 600.00 in all')
  matched.lines.forEach((line,index)=>assert.match(line,
    new RegExp(`^pay-${index+1}: USD ${index+1}00\\.00 from customer-${index+1} on .+, referred by Stella Media$`)))
  assert.equal(matched.lines.length,3)

  const wrong=[ids[0],'pay-9',ids[1],ids[2]]
  const {items,lines:shown,pages,result}=await approved('claim.resolve',{saleIds:wrong})
  assert.equal(items[1],'3 sales, USD 600.00 in all')
  assert.equal(shown.length,4)
  assert.match(shown[0],/^pay-1: USD 100\.00 from customer-1 on .+, credit to Stella Media$/)
  assert.match(shown[1],/^pay-9: no payment is recorded/)
  assert.match(shown[2],/^pay-2: USD 200\.00 from customer-2 on .+, credit to Stella Media$/)
  assert.match(shown[3],/^pay-3: USD 300\.00 from customer-3 on .+, credit to Stella Media$/)
  for(const page of pages)for(const line of [items[1],...shown])assert.ok(page.includes(line),line)
  assert.deepEqual(result.sales.map(row=>row.saleId),ids)
  assert.ok(result.sales.every(row=>row.claimId))
  assert.deepEqual(result.refused,[{saleId:'pay-9',reason:'Sale not found.'}])

  // The same list again, with a new yes, changes no decision and posts nothing twice.
  const first=await approved('commission.reconcile',{})
  assert.deepEqual(first.result.lines.map(line=>line.cents),[1000,2000,3000])
  const before=await book()
  await approved('tracking.inspect',{saleIds:ids})
  await approved('claim.resolve',{saleIds:wrong})
  assert.deepEqual((await approved('commission.reconcile',{})).result,{lines:[],issues:[]})
  const after=await book()
  for(const part of ['claims','decisions','lines'])assert.deepEqual(after[part],before[part],part)
  assert.deepEqual(after.extra.decision,before.extra.decision)
  assert.equal(after.lines.length,3)
})

test('a malformed list is refused before the owner is asked',async t=>{
  const {attempt,ask,call,s}=await weekOfSales(t)
  await ask()
  for(const name of ['tracking.inspect','claim.resolve'])for(const data of [
    {saleIds:[]},{saleIds:'pay-1'},{saleIds:['pay-1','pay-1']},{saleIds:['pay-1',' ']},{saleIds:['pay-1',7]},
    {saleIds:Array.from({length:101},(_,index)=>'pay-'+index)},{saleIds:ids,saleId:'pay-1'},
  ])assert.equal(error(await attempt(name,data))?.code,'invalid_arguments',name+' '+JSON.stringify(data).slice(0,60))
  assert.equal(await s.env.DB.prepare('SELECT COUNT(*) AS n FROM agent_door_approvals').first('n'),0)
  await s.adopt(autonomousPolicy())
  assert.deepEqual((await s.tool('workspace.read',{data:{}})).structuredContent.result.sales,ids.map(id=>({id,mode:'live',code:'STELLA10'})))
  // A list without one good sale is an error, so an agent cannot read it as done.
  const none=error(await attempt('claim.resolve',{saleIds:['pay-8','pay-9']}))
  assert.match(none.reason,/No sale could be handled\. Sale pay-8: Sale not found\. Sale pay-9: Sale not found\./)
  assert.equal((await call('claim.resolve',{saleIds:['pay-1']})).sales.length,1)
})
