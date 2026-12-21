import { withheldClasses } from './policy-evidence.mjs'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {autonomousPolicy} from './agent-signing.mjs'
import {member} from './recipient.mjs'
import {close,event,policy,ownerPage,queueRow,approvalViews} from './payout-policy.mjs'

const ownerApproval=async(s,result)=>{
  assert.equal(result.resultType,'input_required')
  const id=result._meta['com.runeditrun/approval'].id
  const response=await s.send('/agents/api/approvals/'+id,undefined,{cookie:s.cookie})
  return (await response.json()).approval
}

test('programme exposure and a sales contact’s private commitment never become payout amounts',async t=>{
  const {s,args,shadow,terms}=await close(t)
  await shadow()
  const {token}=await member(s,'referrals')
  const partnerId='agency'
  const {revision}=(await s.tool('partner.read',{data:{partnerId}},token)).structuredContent
  const document=autonomousPolicy()
  document.reviewers=['role:owner']
  document.rules.push({id:'terms',class:'commitment',do:'review'})
  await s.adopt(document)
  // The sale, commission and shadow sale contribute 3000 + 1500 + 12000 cents.
  const published=await s.tool('programme.publish',args({...terms,id:'later',effectiveAt:'2026-05-01'}))
  const review=published._meta['com.runeditrun/review'].id
  const exposure=queueRow(await ownerPage(s),'review',review)
  assert.match(exposure,/Financial actions: Policy amount USD 165\.00 \(16,500 minor units\)/)
  assert.match(exposure,/Commitments: Policy amount USD 165\.00 \(16,500 minor units\)/)
  assert.doesNotMatch(exposure,/Amount:|Payee:|USD 15\.00|unit unknown/)

  document.rules.push({id:'referral',class:'commitment',agent:token.act.sub,do:'approval',approver:['role:owner'],wait:'PT1H'})
  await s.adopt(document)
  const input=args({id:'private',partnerId,actor:token.email,customer:'another',offering:'Annual',
    kind:'introduction',occurredAt:'2026-02-04T00:00:00Z',evidence:'crm/another'})
  const result=await s.tool('claim.record',{...input,revision},token)
  const approval=await ownerApproval(s,result)
  assert.equal((await withheldClasses(s,result)).find(c=>c.class==='commitment').facts.measure,0)
  for(const html of await approvalViews(s,approval)){
    assert.match(html.split('<button')[0],/Commitments: Policy amount USD 0\.00 \(0 minor units\)/)
    assert.match(html,/No new commitment or contact/)
    assert.doesNotMatch(html,/Amount:|Payee:|USD (165|15|120)\.00|\b(16500|12000|1500) USD|unit unknown/)
  }
})

test('unknown tools, fields, currencies and invalid measures keep their recorded values on both queues',async t=>{
  const {s,args,record}=await close(t)
  await s.adopt(policy('review'))
  const first=await record(args(event('first',400)))
  const review=first._meta['com.runeditrun/review'].id
  await s.adopt(policy('approval'))
  const pending=await ownerApproval(s,await record(args(event('next',100))))
  // Model unfamiliar saved records in this disposable store. Never act on them.
  const db=s.env.DB
  for(const [tool,risk,measure,currency] of [
    ['retired.export','money',1500,'USD'],
    ['rattan.payout.export','commitment',1500,'USD'],
    ['rattan.payout.record_receipts','money',1500,'EUR'],
    ['rattan.payout.export','money',1500,'ZZZ'],
    ['rattan.payout.record_receipts','money',1.5,'USD'],
    ['rattan.payout.record_receipts','money',-1500,'USD'],
  ]){
    const classes=[{class:risk,facts:{measure,currency}}]
    const summary={amount:{value:12.35,currency}}
    await db.batch(['reviews','approvals'].map(table=>db.prepare('UPDATE agent_door_'+table+
      " SET saved=json_set(saved,'$.tool',?,'$.classes',json(?),'$.summary',json(?)) WHERE id=?")
      .bind(tool,JSON.stringify(classes),JSON.stringify(summary),table==='reviews'?review:pending.id)))
    const row=queueRow(await ownerPage(s),'review',review)
    for(const html of [row,...await approvalViews(s,pending)]){
      assert.ok(html.includes('Recorded value '+measure+' ('+currency+', unit unknown)'))
      if(tool==='rattan.payout.export'&&currency==='USD')assert.match(html,/Amount: USD 12\.35/)
      else assert.ok(html.includes('Amount: Recorded value 12.35 ('+currency+', unit unknown)'))
      assert.doesNotMatch(html,/USD 15\.00|EUR 15\.00|1,500 USD/)
    }
  }
})
