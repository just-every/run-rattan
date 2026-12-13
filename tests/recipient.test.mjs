import {test} from 'node:test'
import assert from 'node:assert/strict'
import {installation} from './installation.mjs'
import {member,prepareOffer} from './recipient.mjs'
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
  const respond=(cookie,termsId)=>request(post(path,cookie,{termsId,revision}))
  const lookup=token=>tool('partner.read',{data:{inviteId:offer.id}},token)
  const confirm=(key,extra={})=>tool('partner.record_acceptance',{revision:key==='premature'?revision:revision+1,
    data:{inviteId:offer.id,termsId:offer.termsId,...extra},idempotency_key:key},person.token)
  assert.equal((await read(person.cookie,origin+'/app')).status,403)
  assert.equal((await read(other.cookie)).status,404)
  assert.equal((await respond(other.cookie,offer.termsId)).status,400)
  assert.equal((await respond(person.cookie,'stale-terms')).status,400)
  assert.equal((await lookup(other.token)).isError,true)
  assert.equal((await lookup(person.token)).structuredContent.result.status,'open')
  assert.equal((await confirm('premature',{evidence:'invented'})).isError,true)
  assert.equal((await tool('workspace.read')).structuredContent.result.partners.length,0)
  assert.equal((await read(person.cookie)).status,200)
  const accepted=await respond(person.cookie,offer.termsId)
  assert.equal(accepted.status,303)
  const home=await read(person.cookie,new URL(accepted.headers.get('location'),origin))
  assert.equal(home.status,200)
  assert.ok((await home.text()).includes(offer.name))
  assert.equal((await confirm('wrong',{evidence:'invented'})).isError,true)
  const receipt=(await confirm('verified')).structuredContent
  assert.equal(receipt.revision,revision+1)
  assert.equal(receipt.result.actor,person.token.email)
  assert.equal(receipt.result.termsId,offer.termsId)
  assert.equal((await lookup(person.token)).structuredContent.result.acceptedAt,receipt.result.at)
  assert.equal((await tool('workspace.read',{},person.token)).isError,true)
  assert.equal((await tool('workspace.revision',{},person.token)).isError,true)
  assert.equal((await tool('workspace.read')).structuredContent.result.partners.length,1)
})
