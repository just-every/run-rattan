import { withheldClasses } from './policy-evidence.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {installation} from './installation.mjs'
import {member,prepareOffer,offerFormRevision} from './recipient.mjs'
import {autonomousPolicy} from './agent-signing.mjs'
import {origin,post} from './close.mjs'

test('A named recipient without membership accepts natively and their agent verifies the exact assent',async t=>{
  const state=await installation(t)
  const {adopt,request,tool}=state
  await adopt(autonomousPolicy())
  const person=await member(state,'stella'), other=await member(state,'other')
  const {revision,url,offer}=await prepareOffer(state)
  const path=new URL(url).pathname+new URL(url).search
  const read=async (cookie,address=url)=>request(new Request(address,{headers:{cookie}}))
  const version=await offerFormRevision(state,person.cookie,url)
  const respond=(cookie,termsId,formRevision=version)=>request(post(path,cookie,{termsId,revision:formRevision}))
  const lookup=token=>tool('partner.read',{data:{inviteId:offer.id}},token)
  const confirm=(extra={})=>tool('partner.record_acceptance',{
    data:{inviteId:offer.id,termsId:offer.termsId,...extra}},person.token)
  assert.equal((await read(person.cookie,origin+'/app')).status,403)
  assert.equal((await read(other.cookie)).status,404)
  assert.equal((await respond(other.cookie,offer.termsId)).status,400)
  assert.equal((await respond(person.cookie,'stale-terms')).status,400)
  assert.equal((await lookup(other.token)).isError,true)
  assert.equal((await lookup(person.token)).structuredContent.result.status,'open')
  assert.equal((await confirm({evidence:'invented'})).isError,true)
  assert.equal((await tool('workspace.read')).structuredContent.result.partners.length,0)
  assert.equal((await read(person.cookie)).status,200)
  const accepted=await respond(person.cookie,offer.termsId)
  assert.equal(accepted.status,303)
  const home=await read(person.cookie,new URL(accepted.headers.get('location'),origin))
  assert.equal(home.status,200)
  assert.ok((await home.text()).includes(offer.name))
  assert.equal((await confirm({evidence:'invented'})).isError,true)
  const receipt=(await confirm()).structuredContent
  assert.notEqual(receipt.revision,version)
  assert.equal((await tool('workspace.revision')).structuredContent.revision,revision+1)
  assert.equal((await respond(person.cookie,offer.termsId)).status,409)
  assert.equal(receipt.result.actor,person.token.email)
  assert.equal(receipt.result.termsId,offer.termsId)
  assert.equal((await lookup(person.token)).structuredContent.result.acceptedAt,receipt.result.at)
  assert.equal((await tool('workspace.read',{},person.token)).isError,true)
  assert.equal((await tool('workspace.revision',{},person.token)).isError,true)
  assert.equal((await tool('workspace.read')).structuredContent.result.partners.length,1)
})

test('other memberships and revenue cannot change a recipient’s decision metadata',async t=>{
  const state=await installation(t)
  const {adopt,request,tool}=state
  await adopt(autonomousPolicy())
  const person=await member(state,'stella')
  const {revision,url,offer}=await prepareOffer(state)
  const params={data:{inviteId:offer.id}}
  const decision=reply=>reply._meta?.['com.runeditrun/decision']??reply.error?.data?._meta?.['com.runeditrun/decision']
  const measures=reply=>decision(reply).classes.map(({class:kind,facts})=>[kind,facts.measure])
  const readOffer=()=>tool('partner.read',params,{...person.token,scope:'rattan:partner:read'})
  const expected=measures(await readOffer())
  const {example}=await import('./close.mjs')
  const shadow=await tool('claim.reconcile_shadow',{data:example,revision,idempotency_key:'other-partners'})
  assert.ok(shadow.structuredContent)
  assert.deepEqual(measures(await readOffer()),expected)
  const ownerRead=await tool('partner.read',params)
  assert.ok(decision(ownerRead).classes.find(row=>row.class==='sensitive').facts.measure>
    decision(await readOffer()).classes.find(row=>row.class==='sensitive').facts.measure)
  const {heldPolicy}=await import('./agent-signing.mjs')
  await adopt(heldPolicy())
  const pending=await readOffer()
  assert.ok(pending._meta?.['com.runeditrun/approval'])
  assert.deepEqual((await withheldClasses(state,pending)).map(row=>[row.class,row.facts.measure]),expected)
  const policy=autonomousPolicy()
  policy.rules.push({id:'protect',class:'sensitive',do:'blocked'})
  await adopt(policy)
  const blocked=await readOffer()
  assert.equal(blocked._meta?.['com.runeditrun/error']?.code,'policy_blocked')
  assert.deepEqual((await withheldClasses(state,blocked)).map(row=>[row.class,row.facts.measure]),expected)
  await adopt(autonomousPolicy())
  const path=new URL(url)
  const current=await offerFormRevision(state,person.cookie,url)
  assert.equal((await request(post(path.pathname+path.search,person.cookie,{termsId:offer.termsId,revision:current}))).status,303)

  const noNewCommitments=autonomousPolicy()
  noNewCommitments.rules.push({id:'no-commitment',class:'commitment',do:'blocked'})
  await adopt(noNewCommitments)
  const receipt=await tool('partner.record_acceptance',{data:{inviteId:offer.id,termsId:offer.termsId}},
    {...person.token,scope:'rattan:partner:read'})
  assert.equal(receipt.structuredContent?.result.termsId,offer.termsId)
  assert.deepEqual(measures(receipt),expected)
})

test('offer sign-in returns to the invitation, revoked offers hide assent, and acceptance opens its own portal',async t=>{
  const state=await installation(t)
  const {adopt,request,tool}=state
  await adopt(autonomousPolicy())
  const person=await member(state,'stella')
  const {revision:ready,url,offer,programme}=await prepareOffer(state)
  let revision=ready
  const write=async(name,data)=>{
    const reply=await tool(name,{revision,data,idempotency_key:crypto.randomUUID()})
    assert.ok(reply.structuredContent,JSON.stringify(reply))
    revision=reply.structuredContent.revision
    return reply.structuredContent.result
  }
  const read=(address,cookie)=>request(new Request(new URL(address,origin),{headers:cookie?{cookie}:{}}))
  const signedOut=await read(url)
  const signIn=new URL(signedOut.headers.get('location'),origin)
  const offerUrl=new URL(url)
  assert.equal(signIn.pathname,'/signin')
  assert.equal(signIn.searchParams.get('returnTo'),offerUrl.pathname+offerUrl.search)
  await write('partner.set_membership',{id:offer.partnerId,name:'First agency',termsId:offer.termsId,
    acceptedAt:'2026-02-04T12:00:00Z',evidence:'agency agreement',ownerEmail:'lead@example.test',
    contacts:[{email:person.token.email,role:'sales'}]})
  await write('programme.publish',{...programme,id:'affiliate-v1',programme:'Affiliate partners',offering:'Studio',track:'affiliate',
    precedence:'code',renewalDays:0,rateBps:0,bounty:2000})
  const application={email:person.token.email,role:'sales',partnerId:'affiliate',name:'Stella Affiliate',termsId:'affiliate-v1',
    applicationId:'apply-affiliate',formId:'intake',outcome:'approved',evidence:'application-verified',identityEvidence:'roster-match'}
  await write('partner.set_membership',application)
  const second=await write('partner.invite',{...offer,id:'offer-affiliate',termsId:application.termsId,
    name:application.name,partnerId:application.partnerId,applicationId:application.applicationId})
  await write('partner.set_membership',{...application,outcome:'declined',evidence:'withdrawn application'})
  const blocked=await read(second.delivery.url,person.cookie)
  assert.equal(blocked.status,200)
  assert.doesNotMatch(await blocked.text(),/<form method="post"/)
  const approved={...application,applicationId:'reapply'}
  await write('partner.set_membership',approved)
  const reapply='/partner/invitations?applicationId=reapply'
  const version=await offerFormRevision(state,person.cookie,reapply)
  const accepted=await request(post(reapply,person.cookie,{termsId:approved.termsId,revision:version}))
  assert.equal(accepted.headers.get('location'),'/app?partner=affiliate')
  for(const path of ['/app/reports','/app/payouts','/app/partners','/app/programme','/app/report.csv?mode=shadow']){
    assert.equal((await read(path,person.cookie)).status,403)
  }
  const portal=await (await read(accepted.headers.get('location'),person.cookie)).text()
  assert.match(portal,/<h1>Stella Affiliate<\/h1>/)
  assert.match(portal,/value="stella-media"/)
  revision=(await tool('workspace.revision')).structuredContent.revision
  await write('partner.set_membership',{id:offer.partnerId,endedAt:new Date().toISOString(),evidence:'end first membership'})
  const active=await (await read('/app',person.cookie)).text()
  assert.match(active,/<h1>Stella Affiliate<\/h1>/)
  assert.doesNotMatch(active,/First agency/)
  assert.equal((await read('/app?partner='+offer.partnerId,person.cookie)).status,403)
})
