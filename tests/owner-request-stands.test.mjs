// Sales keep coming in while the owner decides. A request waits as long as a yes still does what the owner read.
// RATTAN_BUILT_WORKER=1 runs the emitted Worker.
import assert from 'node:assert/strict'
import test from 'node:test'
import { asking, askOwner, failure, terms } from './owner-request.mjs'
import { member } from './recipient.mjs'
import { savedBook } from './saved.mjs'

const on = day => new Date(Date.UTC(2026, 1, day)).toISOString()
const paid = (id, customer, day, cents, more) => ({ id, saleId: id, kind: 'sale', mode: 'live', customer, offering: 'Annual', cents, occurredAt: on(day), evidence: 'bank/' + id, ...more })
const claim = (partnerId, customer, occurredAt = '2026-01-20T00:00:00Z') => ({ id: partnerId + '-' + customer, partnerId, actor: `sales@${partnerId}.example`, customer, offering: 'Annual', kind: 'introduction', occurredAt, evidence: 'crm/1' })

/** Two partners with a customer and a paid sale each. Every call carries the latest revision. */
async function programme(t, actions) {
  const lab = await asking(t, actions), db = lab.s.env.DB
  const input = async data => ({ data, revision: await db.prepare('SELECT coalesce(max(revision),0) AS n FROM rattan_revisions').first('n'), idempotency_key: crypto.randomUUID() })
  const ask = async (name, data) => lab.ask(name, data, await input(data)), agreed = async (name, data) => lab.agreed(name, data, await input(data))
  await agreed('programme.publish', terms)
  for (const [id, customer] of [['north', 'Alder'], ['south', 'Birch']]) {
    await agreed('partner.set_membership', { id, name: id + ' agency', termsId: terms.id, acceptedAt: '2026-01-05T00:00:00Z', evidence: 'agreement/' + id, contacts: [{ email: `sales@${id}.example`, role: 'sales' }] })
    await agreed('claim.record', claim(id, customer))
  }
  const sell = async (...facts) => {
    await agreed('source.reconcile', { facts })
    for (const { id, kind } of facts) if (kind === 'sale') await agreed('claim.resolve', { saleId: id })
    await agreed('commission.reconcile', {})
  }
  await sell(paid('a1', 'Alder', 1, 100000), paid('b1', 'Birch', 1, 50000))
  const prepare = id => ask('payout.prepare', { id, partnerId: 'north', mode: 'live', cutoff: on(20) })
  return { ...lab, ask, agreed, sell, prepare, book: () => savedBook(db) }
}

test('a payout, its receipt and an introduction outlast a week of sales, and the owner pays the sum they saw', async t => {
  const { ask, sell, prepare, book } = await programme(t)
  const payout = await prepare('feb'), intro = await ask('claim.record', claim('south', 'Cedar')), { ask: before } = await payout.today()
  assert.equal(before.subject, 'north agency, live payout of USD 100.00')
  await sell(paid('b2', 'Birch', 10, 7000))
  await sell(paid('a2', 'Alder', 25, 9000)) // The same partner, after the last day of this payout.
  const { state, ask: after } = await payout.today()
  assert.deepEqual([state, after], ['pending', before])
  assert.equal((await payout.again()).resultType, 'input_required')
  // Both answered at once: neither ends the other.
  assert.deepEqual((await Promise.all([payout.yes(), intro.yes()])).map(reply => reply.approval.state), ['executed', 'executed'])
  assert.equal((await payout.again()).structuredContent.result.cents, 10000)

  const receipt = await ask('payout.record_receipts', { id: 'r1', batchId: 'feb', status: 'settled', cents: 10000, evidence: 'bank/feb', occurredAt: new Date().toISOString() })
  await sell(paid('b3', 'Birch', 26, 3000))
  assert.equal((await receipt.today()).state, 'pending')
  assert.equal((await receipt.yes()).approval.state, 'executed')
  const { batches, receipts, claims } = await book()
  assert.deepEqual([batches.map(row => row.cents), receipts.map(row => [row.batchId, row.cents]), claims.at(-1).customer], [[10000], [['feb', 10000]], 'Cedar'])
})

test('a posting outlasts the ruling that credits the same partner for a repeat payment', async t => {
  const { ask, agreed, book } = await programme(t)
  await agreed('source.reconcile', { facts: [paid('a2', 'Alder', 10, 9000)] })
  const posting = await ask('commission.reconcile', {}), { ask: before } = await posting.today()
  await agreed('claim.resolve', { saleId: 'a2' })
  const { state, ask: after } = await posting.today()
  assert.deepEqual([state, after], ['pending', before])
  assert.equal((await posting.yes()).approval.state, 'executed')
  const { lines, extra } = await book(), posted = lines.at(-1)
  assert.deepEqual([posted.saleId, posted.partnerId, posted.cents], ['a2', 'north', 900])
  assert.equal(extra.commission.at(-1).renewalDecision.claimId, posted.claimId)

  // A payment that was not in the request changes what a yes would post.
  await agreed('source.reconcile', { facts: [paid('a3', 'Alder', 11, 9000)] })
  const short = await ask('commission.reconcile', {})
  await agreed('source.reconcile', { facts: [paid('a4', 'Alder', 12, 9000)] })
  assert.equal((await short.today()).state, 'ended')
})

test('a request that reads another service outlasts what a partner enters and ends with a new company record', async t => {
  const plan = { id: 'case', revision: 'r1', partnerId: 'north', claimId: 'north-Alder', kind: 'introduction', disposition: 'allowed', channel: 'mail', authorityEvidence: 'terms', purpose: 'Introduce',
    audience: ['buyer@alder.example', 'sales@north.example'], dueAt: '2099-01-01T00:00:00Z', validUntil: '2099-02-01T00:00:00Z', proof: 'delivery', factIds: [], materialIds: [] }
  const { s, ask, agreed, sell, book } = await programme(t, async () => Response.json({ plan, materials: [], evidence: [] }))
  await agreed('partner.set_membership', { id: 'south', contacts: [{ email: 'south@example.test', role: 'sales' }], evidence: 'agreement/contacts' })
  await s.adopt(askOwner({ id: 'partner', class: '*', agent: 'agent-south', do: 'autonomous' }))
  const { token } = await member(s, 'south')
  const ended = await ask('handoff.sync', { caseId: 'case' })
  await sell(paid('b2', 'Birch', 10, 7000))
  assert.equal((await ended.today()).state, 'ended')

  const waiting = await ask('handoff.sync', { caseId: 'case' })
  const { revision } = (await s.tool('partner.read', { data: { partnerId: 'south' } }, token)).structuredContent
  const entered = await s.tool('claim.record', { data: { ...claim('south', 'Cedar'), actor: 'south@example.test' }, revision, idempotency_key: 'entry' }, token)
  assert.ok(entered.structuredContent, JSON.stringify(failure(entered)))
  assert.equal((await waiting.today()).state, 'pending')
  assert.equal((await waiting.yes()).approval.state, 'executed')
  const { extra, claims } = await book()
  assert.deepEqual([extra['actions.plans'].map(row => row.id), claims.at(-1).customer], [['case'], 'Cedar'])
})

test('a request ends when its sum, a rival or the policy limit changed, and the agent reads what changed', async t => {
  const { s, agreed, sell, prepare, book } = await programme(t)
  const read = async request => {
    const reply = await request.again()
    assert.equal(failure(reply).code, 'approval_evidence_changed')
    return reply.content[0].text
  }
  const sum = await prepare('one')
  await sell(paid('r1', 'Alder', 12, 40000, { saleId: 'a1', kind: 'refund' }))
  assert.equal((await sum.today()).state, 'ended')
  // The agent learns it without waiting for the owner, and once more after a late yes, which saves nothing.
  const change = /When it was asked: .*USD 100\.00.*Now: .*USD 60\.00/
  assert.match(await read(sum), change)
  const saved = await book(), late = await sum.yes()
  assert.deepEqual([late.approval.state, late.approval.code], ['refused', 'approval_evidence_changed'])
  assert.match(await read(sum), change)
  assert.deepEqual(await book(), saved)
  // What is kept of a decided request names nobody.
  assert.doesNotMatch(await s.env.DB.prepare('SELECT result FROM agent_door_approvals WHERE id=?').bind(sum.id).first('result'), /Alder|north agency|USD \d/)

  const rival = await prepare('two')
  await agreed('claim.record', claim('south', 'Alder', '2026-01-25T00:00:00Z'))
  assert.match(await read(rival), /Now: .*south agency also claimed 1 sale/)

  // The programme can outgrow a policy limit that a waiting request was asked below.
  const limited = await prepare('three')
  await sell(paid('b2', 'Birch', 10, 7000))
  const { classes } = await (await prepare('four')).view(), { measure } = classes.find(row => row.class === 'money').facts
  const within = amount => askOwner({ id: 'above', class: 'money', agent: 'workflow-agent', do: 'blocked' },
    { id: 'within', class: 'money', agent: 'workflow-agent', seed: 'rattan', do: 'approval', approver: ['sponsor'], wait: 'PT1H', max: { amount, currency: 'USD' } })
  await s.adopt(within(measure))
  assert.equal((await limited.today()).state, 'pending')
  await s.adopt(within(measure - 1))
  assert.equal((await limited.today()).state, 'ended')
  assert.equal((await limited.yes()).approval.state, 'refused')
  assert.equal((await book()).batches.length, 0)
})
