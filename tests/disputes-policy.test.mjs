import { withheldClasses, independentWithdrawals, withdrawal, withdrawnApproval } from './policy-evidence.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { autonomousPolicy } from './agent-signing.mjs'
import { facts } from './recruitment.mjs'
import { baseline, lab, operation, reader, refused, units } from './disputes.mjs'

const saleId = 'payment-408'
function policy(max, daily, action = 'autonomous', agent = reader.act.sub) {
  const document = autonomousPolicy()
  const scope = { class: 'sensitive', agent }
  document.rules.push({ id: 'over', ...scope, do: 'blocked' },
    { id: 'allowed', ...scope, seed: 'rattan', max, max_per_day: daily, do: action,
      ...(action === 'approval' ? { approver: ['role:owner'], wait: 'PT1H' } : {}) })
  if (action === 'review') document.reviewers = ['role:owner']
  return document
}

async function setup(t) {
  const fixture = await lab(t)
  const { state, collect, resolve, dispute, snapshot, read } = fixture
  await collect(saleId)
  await resolve(saleId)
  await dispute(saleId)
  const owner = { cookie: state.cookie }
  const usage = async (agent = reader.act.sub) => {
    const { results } = await state.env.DB.prepare('SELECT classes FROM agent_door_usage WHERE agent=? ORDER BY rowid')
      .bind(agent).all()
    return results.map(row => JSON.parse(row.classes))
  }
  const hold = async (who = reader, data = { limit: 1 }, revision) => {
    const reply = await read(data, who, revision)
    assert.equal(reply.resultType, 'input_required')
    assert.equal(reply.structuredContent, undefined)
    const path = '/agents/api/approvals/' + reply._meta['com.runeditrun/approval'].id
    const { approval } = await (await state.send(path, undefined, owner)).json()
    assert.deepEqual(approval.classes, units(1))
    assert.deepEqual(approval.summary.arguments, revision === undefined ? { data } : { data, revision })
    assert.deepEqual(approval.summary.nativeTarget, { kind: 'partner dispute revision', id: String((await snapshot()).revision) })
    assert.doesNotMatch(JSON.stringify(approval.summary), /payment-408|agency-7|private-|stella|disputeRef/)
    const decide = (action = 'approve', actor = owner) => state.send(path + '/' + action,
      { revision: approval.revision, summary_sha256: approval.summary_sha256 }, actor)
    const outcome = async action => (await (await decide(action)).json()).approval
    return { decide, outcome, resume: (principal = who, input = data) => read(input, principal, revision, reply.requestState) }
  }
  return { ...fixture, owner, usage, hold }
}

test('Each returned challenge counts once. Invalid filters, stale pages and blocked calls release no records', async t => {
  const { state, read, page, collect, resolve, dispute, snapshot, usage } = await setup(t)
  for (const id of ['next-2', 'last-3']) {
    await collect(id)
    await resolve(id)
    await dispute(id)
  }
  const { revision } = await snapshot()
  const unset = autonomousPolicy()
  unset.rules = [{ id: 'standard', class: 'standard', do: 'autonomous' }]
  await state.adopt(unset)
  refused(await read(), 'policy_unset')
  await state.adopt(policy(2, 3))
  for (const data of [{ limit: 0 }, { limit: 101 }, { limit: 1.2 }, { offset: -1 }, { offset: 1 },
    { offset: 0.1 }, { offset: Number.MAX_SAFE_INTEGER + 1 }, { measure: 0 }, { saleId }, { revision },
    { actor: 'wrong' }, { mode: 'shadow' }, { partnerId: 'other' }, { evidence: 'hidden' }, { resolved: false }]) {
    const invalid = await read(data)
    refused(invalid, 'invalid_arguments')
    assert.equal(facts(invalid), undefined)
  }
  const over = await read()
  refused(over, 'policy_blocked')
  assert.deepEqual(await withheldClasses(state, over), units(3))
  assert.deepEqual(await usage(), [])
  const empty = await page({ offset: 3 }, revision)
  assert.deepEqual(empty.result.disputes, [])
  assert.equal(empty.result.nextOffset, null)
  const first = await page({ limit: 2 })
  assert.deepEqual(first.result.disputes.map(row => row.saleId), [saleId, 'next-2'])
  assert.equal(first.result.nextOffset, 2)
  assert.doesNotMatch(JSON.stringify(first), /last-3/)
  await state.reopen()
  const continuation = { limit: 2, offset: first.result.nextOffset }
  const last = await page(continuation, first.revision)
  assert.deepEqual(last.result.disputes.map(row => row.saleId), ['last-3'])
  assert.equal(last.result.nextOffset, null)
  refused(await read({ limit: 1 }), 'policy_blocked')
  assert.deepEqual(await usage(), [units(0), units(2), units(1)])
  await collect('unrelated')
  const stale = await read(continuation, reader, revision)
  refused(stale, 'revision_conflict')
  assert.match(stale._meta['com.runeditrun/error'].next, /first page/)
  assert.deepEqual(await usage(), [units(0), units(2), units(1)])
})

test('Owner decisions bind the first and continued pages across restart and a same-count correction', async t => {
  const { state, hold, dispute, write, claimId, staff, snapshot, usage } = await setup(t)
  await dispute(saleId, 'private-second')
  await state.adopt(policy(1, 10, 'approval'))
  const rejected = await hold()
  assert.equal((await rejected.decide('approve', { cookie: staff.partner.cookie })).status, 403)
  assert.equal((await rejected.outcome('reject')).state, 'rejected')
  refused(await rejected.resume(), 'approval_rejected')
  const approved = await hold()
  assert.deepEqual(await usage(), [])
  assert.equal((await approved.outcome()).state, 'executed')
  await state.reopen()
  const first = (await approved.resume()).structuredContent
  assert.equal(first.result.disputes[0].saleId, saleId)
  assert.equal(first.result.disputes[0].laterDecisionAt, null)
  assert.deepEqual((await approved.resume()).structuredContent.result.disputes, first.result.disputes)
  refused(await approved.resume(reader, { limit: 2 }), 'invalid_arguments')
  // The key that asked is short-lived: a later one collects the same receipt under its own consent.
  assert.deepEqual((await approved.resume({ ...reader, consent: 'different' })).structuredContent.result.disputes, first.result.disputes)
  const held = await hold()
  const next = await hold(reader, { limit: 1, offset: first.result.nextOffset }, first.revision)
  await write('claim.resolve', { saleId, claimId, evidenceId: claimId })
  const corrected = await snapshot()
  for (const pending of [held, next]) assert.equal((await pending.outcome()).code, 'approval_evidence_changed')
  refused(await approved.resume(), 'approval_evidence_changed')
  assert.deepEqual(await usage(), [units(1)])
  const fresh = await hold()
  assert.equal((await fresh.outcome()).state, 'executed')
  assert.ok((await fresh.resume()).structuredContent.result.disputes[0].laterDecisionAt)
  assert.deepEqual(await usage(), [units(1), units(1)])
  assert.deepEqual(await snapshot(), corrected)
})

test('A held delegation cannot outlive the roster even if the native account remains active', async t => {
  const { state, hold, staff, usage, metadata } = await setup(t)
  await staff.roster()
  const admin = { ...staff.ops.token, scope: metadata.rattan_company_scopes['rattan.' + operation].join(' ') }
  await state.adopt(policy(1, 5, 'approval', admin.act.sub))
  const first = await hold(admin)
  assert.equal((await first.outcome()).state, 'executed')
  assert.equal((await first.resume()).structuredContent.result.disputes[0].saleId, saleId)
  const next = await hold(admin)
  await staff.roster('member')
  await state.reopen()
  assert.equal((await next.outcome()).state, 'refused')
  refused(await first.resume(), 'forbidden')
  refused(await next.resume(), 'forbidden')
  assert.deepEqual(await usage(admin.act.sub), [units(1)])
})

test('Pause, tighter policy, revoked authority and Stop block fresh pages and approved resumes', independentWithdrawals(async (t, ending) => {
  const { state, hold, read, owner, usage } = await setup(t)
  const document = policy(1, 10, 'approval')
  await state.adopt(document)
  const approved = await hold()
  assert.equal((await approved.outcome()).state, 'executed')
  assert.equal((await state.send('/agents/api/pause', { paused: true }, owner)).status, 200)
  refused(await read(), 'agents_paused')
  refused(await approved.resume(), 'agents_paused')
  assert.equal((await state.send('/agents/api/pause', { paused: false }, owner)).status, 200)
  await state.adopt(policy(1, 1))
  refused(await approved.resume(), 'approval_authority_lost')
  await state.adopt(document, { paused: true })
  refused(await read(), 'agents_paused')
  if (ending !== 'stop') {
    const revoked = withdrawal(ending, reader)
    await state.adopt(document)
    const pending = await hold()
    await state.adopt(document, { revoked })
    await withdrawnApproval(await pending.decide())
    refused(await approved.resume(), 401)
    refused(await read(), 401)
  } else {
    await state.adopt(document)
    const stopped = await hold()
    await state.roster(null, true)
    await state.reopen()
    assert.equal((await stopped.decide()).status, 403)
    refused(await read(), 401)
    refused(await approved.resume(), 401)
  }
  assert.deepEqual(await usage(), [units(1)])
}))

test('Retained-store undo preserves owner review, original explanation, decision history and page charge', async t => {
  const { state, write, claimId, read, owner, usage, snapshot, explain } = await setup(t)
  await write('claim.resolve', { saleId, claimId, evidenceId: claimId })
  const before = await snapshot()
  const original = (await explain({ saleId }, { scope: 'rattan:claim:read' })).structuredContent
  await state.adopt(policy(1, 1, 'review'))
  const response = await read()
  const [row] = response.structuredContent.result.disputes
  assert.equal(row.laterDecisionAt, original.result.history[1].occurredAt)
  const reviews = async () => (await (await state.send('/agents/api/reviews', undefined, owner)).json()).reviews
  const id = response._meta['com.runeditrun/review'].id
  assert.equal((await state.send('/agents/api/reviews/' + id + '/reviewed', {}, owner)).status, 200)
  const recorded = await reviews()
  assert.equal(recorded.length, 1)
  assert.equal(recorded[0].state, 'reviewed')
  assert.deepEqual(recorded[0].classes, units(1))
  assert.doesNotMatch(JSON.stringify(recorded), /payment-408|agency-7|private-|stella|disputeRef/)
  if (baseline) {
    await state.reopen(baseline)
    assert.deepEqual((await state.call('tools/list', {}, reader)).tools, [])
    refused(await read(), 400)
    assert.deepEqual((await explain({ saleId }, { scope: 'rattan:claim:read' })).structuredContent, original)
    assert.deepEqual(await reviews(), recorded)
    assert.deepEqual(await usage(), [units(1)])
    assert.deepEqual(await snapshot(), before)
  }
  await state.reopen()
  assert.deepEqual(await reviews(), recorded)
  assert.deepEqual(await usage(), [units(1)])
  refused(await read(), 'policy_blocked')
  assert.deepEqual((await explain({ disputeRef: row.disputeRef }, { scope: 'rattan:claim:read' })).structuredContent, original)
  assert.deepEqual(await snapshot(), before)
})
