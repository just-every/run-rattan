import {test} from 'node:test'
import assert from 'node:assert/strict'
import {companyStore} from './computer.mjs'
import {autonomousPolicy} from './agent-signing.mjs'
import {origin,post} from './close.mjs'

const day=86400000
const terms={id:'affiliate-v1',programme:'Referrals',track:'affiliate',offering:'Annual',effectiveAt:'2026-01-01',
  windowDays:30,holdDays:14,renewalDays:0,rateBps:2000,bounty:0,minimum:0,precedence:'code',bountyRefund:'prorate',
  eligibleCustomers:'any',qualification:'paid-sale',payoutSchedule:'monthly',adjustmentRule:'carry-forward',
  promotion:'Use approved materials.',disclosure:'I may earn a commission.'}
const target='https://shop.example/annual?ref=stella'
const later=()=>new Promise(done=>setTimeout(done,15)).then(()=>new Date().toISOString())

function agent(state) {
  let revision=0,key=0
  return async(name,data,write=true)=>{
    const answer=await state.tool(name,write?{data,revision,idempotency_key:'first-'+(++key)}:{data})
    if(answer.isError)return answer._meta['com.runeditrun/error']
    if(typeof answer.structuredContent.revision==='number')revision=answer.structuredContent.revision
    return answer.structuredContent
  }
}
const offer=()=>({id:'offer-1',partnerId:'stella',name:'Stella Media',email:'Stella@Example.test',role:'finance',
  termsId:terms.id,expiresAt:new Date(Date.now()+7*day).toISOString()})

test('An agent takes a new installation to its first held reward',async t=>{
  const s=await companyStore(t), call=agent(s)
  await s.adopt(autonomousPolicy())
  const page=async(address,cookie=s.cookie)=>s.request(new Request(new URL(address,origin),{headers:{cookie}}))
  await call('programme.publish',terms)

  // The offer alone cannot open for someone without an account, and the answer says so.
  const prepared=await call('partner.invite',offer())
  assert.equal(prepared.recipientSignIn.status,'none')
  assert.match(prepared.recipientSignIn.next,/\/app\/partners.*Give sign-in access.*“You're invited to Rattan”/)
  const {url}=prepared.result.delivery
  assert.match((await page(url,'')).headers.get('location'),/^\/signin/)

  // Only the owner, in their own session, can give the access.
  const give=(cookie,inviteId='offer-1')=>{
    const form=post('/app/partners/access',cookie,{inviteId})
    form.headers.set('cf-connecting-ip','192.0.2.1')
    return s.request(form)
  }
  assert.equal((await give('')).status,303)
  assert.equal((await give(s.cookie,'unknown')).status,409)
  const foreign=post('/app/partners/access',s.cookie,{inviteId:'offer-1'})
  foreign.headers.set('origin','https://elsewhere.example')
  assert.equal((await s.request(foreign)).status,403)
  assert.match(await (await page('/app/partners')).text(),/Open invitations<.*Terms offered<.*20% of net collections · affiliate-v1<.*finance · sees own earnings and payments<.*The link works once, for seven days\..*Give sign-in access.*Track and terms</s)
  const given=await give(s.cookie)
  assert.equal(given.status,200)
  assert.match(given.headers.get('cache-control'),/no-store/)
  const link=(await given.text()).match(/https:[^<\s]+\/auth\/confirm\?token=([\w-]+)/)
  assert.ok(link,'with mail off the owner receives the single-use link')
  const read=()=>call('partner.read',{inviteId:'offer-1'},false)
  const waiting=await read()
  assert.equal(waiting.recipientSignIn.status,'invited')
  assert.ok(!JSON.stringify(waiting).includes(link[1]),'the agent never receives the link')

  // The link lands on the offer. Access alone shows no partner record and records no assent.
  const joined=await s.account('confirm',{token:link[1]})
  const cookie=joined.headers.get('set-cookie').split(';')[0]
  assert.equal(new URL(joined.headers.get('location'),origin).href,url)
  assert.equal((await page('/app',cookie)).status,403)
  assert.equal((await give(cookie)).status,403)
  const first=(await read()).recipientSignIn
  await call('partner.invite',{id:'offer-1',deliveryStatus:'unknown',evidence:'mail/attempt'})
  const ready=await read()
  assert.equal(ready.recipientSignIn.status,'active')
  assert.notEqual(ready.recipientSignIn.next,first.next,'an offer that may have been sent is not offered for sending again')
  assert.equal(ready.result.acceptance,null)
  const opened=await (await page(url,cookie)).text()
  // They agree to rules they can read, without the store's own field names.
  assert.match(opened,/You earn<\/span><strong>20% of what the customer pays, after discounts and refunds and without tax/)
  assert.match(opened,/On which payments<\/span><strong>The first payment only/)
  assert.doesNotMatch(opened,/renewal days|T00:00:00|already brought/)
  const form=opened.match(/name="revision" value="([^"]+)"/)[1]
  const {pathname,search}=new URL(url)
  assert.equal((await s.request(post(pathname+search,cookie,{termsId:terms.id,revision:form}))).status,303)
  const accepted=await read()
  assert.equal(accepted.result.acceptance.actor,'stella@example.test')
  assert.equal(accepted.recipientSignIn,undefined)
  assert.equal((await give(s.cookie)).status,409)
  await call('workspace.revision',{},false)

  // The refusal names the step that clears it.
  const link1={partnerId:'stella',url:target,expiresAt:new Date(Date.now()+30*day).toISOString(),requestId:'link-1'}
  assert.match((await call('tracking.issue',link1)).reason,/tracking\.observe kind "destination"/)
  await call('tracking.observe',{kind:'destination',url:target,evidence:'site/annual'})
  const {result:issued}=await call('tracking.issue',link1)
  assert.equal((await call('tracking.issue',link1)).result.href,issued.href)
  assert.ok((await (await page('/app?partner=stella',cookie)).text()).includes(issued.href),'the partner sees the link to share')
  assert.equal((await page(issued.href,'')).headers.get('location'),target)

  const clickedAt=await later(), checkoutAt=await later(), paidAt=await later()
  const sale={id:'pay-1',saleId:'pay-1',kind:'sale',customer:'customer-1',offering:'Annual',occurredAt:paidAt,mode:'live',cents:10000,evidence:'bank/1'}
  await call('source.reconcile',{facts:[sale]})
  // Deciding too early withholds credit. The late checkout must not look settled at zero.
  assert.equal((await call('claim.resolve',{saleId:'pay-1'})).result.claimId,null)
  assert.deepEqual((await call('commission.reconcile',{})).result,{lines:[],issues:[]})
  await call('tracking.observe',{kind:'checkout',id:'checkout-1',saleId:'pay-1',linkId:issued.id,linkSource:'click',
    consent:true,clickedAt,occurredAt:checkoutAt,evidence:'site/checkout-1'})
  const {result:inspected}=await call('tracking.inspect',{saleId:'pay-1'})
  assert.equal(inspected.status,'attributed')
  const early=(await call('commission.reconcile',{})).result
  assert.equal(early.lines.length,0)
  assert.match(early.issues[0].reason,/Run claim\.resolve/)
  assert.equal((await call('claim.resolve',{saleId:'pay-1'})).result.claimId,inspected.claimId)
  const {lines:[line],issues}=(await call('commission.reconcile',{})).result
  assert.deepEqual(issues,[])
  assert.equal(line.cents,2000)

  // The hold period stands, and the tool's own numbers show it.
  const {result:report}=await call('report.run',{mode:'live'},false)
  assert.equal(report.totals.collectedCents,10000)
  assert.equal(report.balances.heldCents,2000)
  assert.equal(report.balances.maturedOutstandingCents,0)
  const {result:batch}=await call('payout.prepare',{id:'close-1',partnerId:'stella',mode:'live',cutoff:new Date().toISOString()})
  assert.equal(batch.availableToSubmitCents,0)
  assert.equal(batch.withheld[0].hold,'immature')
})

test('Pause and policy still stop an invitation, and an agent has no way to give sign-in access',async t=>{
  const s=await companyStore(t), call=agent(s)
  await s.adopt(autonomousPolicy())
  await call('programme.publish',terms)
  const {tools}=await s.call('tools/list',{})
  assert.ok(!tools.some(tool=>/access|account|operator/.test(tool.name)))
  const policy=autonomousPolicy()
  policy.rules.push({id:'no-access',class:'access',do:'blocked'})
  await s.adopt(policy)
  assert.equal((await call('partner.invite',offer())).code,'policy_blocked')
  await s.adopt(autonomousPolicy(),{paused:true})
  assert.equal((await call('partner.invite',offer())).code,'agents_paused')
  await s.adopt(autonomousPolicy())
  assert.equal((await call('partner.invite',offer())).recipientSignIn.status,'none')
  assert.equal(await s.env.DB.prepare("SELECT COUNT(*) AS n FROM oa_operators WHERE role<>'owner'").first('n'),0)
})

test('Sign-in access never returns to someone turned off, and a closed or conflicting offer gives none',async t=>{
  const s=await companyStore(t), call=agent(s)
  await s.adopt(autonomousPolicy())
  await call('programme.publish',terms)
  await call('partner.invite',offer())
  const page=(address,cookie=s.cookie)=>s.request(new Request(new URL(address,origin),{headers:{cookie}}))
  const give=(inviteId='offer-1')=>{
    const form=post('/app/partners/access',s.cookie,{inviteId})
    form.headers.set('cf-connecting-ip','192.0.2.1')
    return s.request(form)
  }
  const person=()=>s.env.DB.prepare("SELECT id,role,status,version FROM oa_operators WHERE email='stella@example.test'").first()
  const access=async()=>(await call('partner.read',{inviteId:'offer-1'},false)).recipientSignIn
  const token=async response=>(await response.text()).match(/\/auth\/confirm\?token=([\w-]+)/)[1]

  // A cancelled invitation stays cancelled when an old Partners page is sent again.
  const unused=await token(await give())
  const {id}=await person()

  // A link nobody used in time reads as sent and unused, so the owner does not take the first press for a failed one.
  const {expires_at:end}=await s.env.DB.prepare('SELECT expires_at FROM oa_tokens WHERE operator_id=?').bind(id).first()
  const expire=at=>s.env.DB.prepare('UPDATE oa_tokens SET expires_at=? WHERE operator_id=?').bind(at,id).run()
  await expire(1)
  assert.equal((await access()).status,'lapsed')
  assert.match(await (await page('/app/partners')).text(),/The link was not used in time<.*Make a new sign-in link/s)
  await expire(end)
  assert.equal((await access()).status,'invited')
  assert.equal((await s.account('invite/cancel',{operatorId:id},{cookie:s.cookie})).status,200)
  assert.equal((await access()).status,'inactive')
  const cancelled=await person()
  assert.equal((await give()).status,409)
  assert.deepEqual(await person(),cancelled)
  assert.equal((await s.account('confirm',{token:unused})).headers.get('set-cookie'),null)
  assert.deepEqual(await person(),cancelled)
  assert.ok(!(await (await page('/app/partners')).text()).includes('/app/partners/access'))

  // Memberships recorded later can contradict an open offer. The page still opens and the offer gives nothing.
  const member=(id,email)=>call('partner.set_membership',{id,name:id,termsId:terms.id,acceptedAt:'2026-01-02T00:00:00Z',
    evidence:'agreement/'+id,contacts:[{email,role:'finance'}]})
  await call('workspace.revision',{},false)
  await call('partner.invite',{...offer(),id:'offer-2',partnerId:'luna',email:'luna@example.test'})
  await member('orbit','luna@example.test')
  await member('luna','other@example.test')
  const listed=await page('/app/partners')
  assert.equal(listed.status,200)
  assert.ok(!(await listed.text()).includes('/app/partners/access'))
  assert.equal((await give('offer-2')).status,409)
  assert.equal(await s.env.DB.prepare("SELECT COUNT(*) AS n FROM oa_operators WHERE email='luna@example.test'").first('n'),0)

  // A link used after its offer closed shows its named recipient the closed offer alone, with no way to accept.
  await call('partner.invite',{...offer(),id:'offer-3',partnerId:'nova',email:'nova@example.test'})
  const late=await token(await give('offer-3'))
  await member('nova','lead@example.test')
  await call('partner.set_membership',{id:'nova',endedAt:new Date().toISOString(),evidence:'notice/nova'})
  assert.equal((await give('offer-3')).status,409)
  assert.equal((await call('partner.read',{inviteId:'offer-3'},false)).recipientSignIn,undefined)
  const joined=await s.account('confirm',{token:late}), cookie=joined.headers.get('set-cookie').split(';')[0]
  const address=joined.headers.get('location'), closed=await (await page(address,cookie)).text()
  assert.match(closed,/This offer cannot be accepted/)
  assert.ok(!closed.includes('<button'))
  await s.request(post(address,cookie,{termsId:terms.id,revision:'stale'}))
  assert.equal((await call('partner.read',{inviteId:'offer-3'},false)).result.acceptance,null)
  for(const path of ['/app','/app?partner=nova','/app/partners'])assert.equal((await page(path,cookie)).status,403)

  // An existing account keeps its role, and stays off once the owner turns it off.
  const nova=()=>s.env.DB.prepare("SELECT id,role,status,version FROM oa_operators WHERE email='nova@example.test'").first()
  const operatorId=(await nova()).id
  await call('partner.invite',{...offer(),id:'offer-4',partnerId:'nova-2',email:'nova@example.test'})
  const active=await nova()
  assert.equal(active.role,'member')
  assert.equal((await give('offer-4')).status,409)
  assert.deepEqual(await nova(),active)
  assert.equal((await s.account('operator/status',{operatorId,status:'inactive'},{cookie:s.cookie})).status,200)
  const off=await nova()
  assert.equal((await give('offer-4')).status,409)
  assert.deepEqual(await nova(),off)
  assert.equal(off.status,'inactive')
  assert.equal((await page('/app',cookie)).status,303)
})
