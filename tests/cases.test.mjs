import assert from 'node:assert/strict'
import { test } from 'node:test'
import { baseline, dueAt, lab, operation, reader } from './cases.mjs'
import { code } from './recruitment.mjs'

test('Restart after reservation finds the original even across plan changes, delayed observations and retained-store undo', async t => {
  const { state, action, page, current, requests } = await lab(t)
  const subject = action('intro-8')
  await subject.sync()
  assert.deepEqual((await page()).cases, [])
  assert.equal((await subject.prepare()).state, 'prepared')
  const attemptId = 'try-8'
  const args = { data: { caseId: 'intro-8', revision: 'r1', attemptId }, revision: await current(), idempotency_key: 'reserve-8' }
  const reserve = () => state.tool('handoff.assign', args, { scope: 'rattan:handoff:manage' })
  const original = (await reserve()).structuredContent
  assert.equal(original.result.dispatch.attemptId, attemptId)
  assert.equal(requests.length, 2)
  await state.reopen()
  const verify = async (attemptState, planChanged = false) => {
    assert.deepEqual((await page()).cases, [{
      caseId: 'intro-8', dueAt, overdue: false, planChanged, state: 'verify_original',
      attemptState, attemptId, nextTool: 'rattan.handoff.sync',
    }])
  }
  await verify('reserved')
  assert.equal(await current(), original.revision)
  assert.equal((await subject.assign('try-again')).dispatch, null)
  for (const kind of ['submitted', 'unknown', 'failed']) {
    subject.observe(kind, kind, { attemptId })
    await subject.sync()
    assert.equal((await subject.record(kind)).attemptState, kind)
    await verify(kind)
    assert.equal((await subject.assign('try-again')).dispatch, null)
  }
  Object.assign(subject.plan, { revision: 'r2', disposition: 'blocked', reason: 'private-no-send' })
  await subject.sync()
  await verify('failed', true)
  subject.observe('late-8', 'verified', { attemptId, revision: 'r1', proof: 'delivery' })
  const beforeSync = await current()
  const synced = await subject.sync()
  assert.ok(synced.evidenceIds.includes('late-8'))
  await state.reopen()
  await verify('failed', true)
  const beforeRecord = await current()
  assert.equal((await subject.record('late-8')).attemptState, 'verified')
  const completed = [{ caseId: 'intro-8', dueAt, overdue: false, planChanged: true, state: 'completed', nextTool: null }]
  assert.deepEqual((await page()).cases, completed)
  const saved = await current()
  t.diagnostic(JSON.stringify({ reserved: original.revision, beforeSync, beforeRecord, completed: saved }))
  const count = requests.length
  if (baseline) {
    await state.reopen(baseline)
    const list = await state.call('tools/list', {}, reader)
    assert.ok(!list.tools.some(tool => tool.name === 'rattan.' + operation))
    assert.equal((await state.tool(operation, { data: {} }, reader)).status, 400)
    assert.equal(await current(), saved)
    assert.deepEqual((await reserve()).structuredContent, original)
  }
  await state.reopen()
  assert.deepEqual((await reserve()).structuredContent, original)
  assert.deepEqual((await page()).cases, completed)
  assert.equal(await current(), saved)
  assert.equal(requests.length, count)
  assert.equal((await subject.prepare()).state, 'completed')
  assert.equal((await subject.assign('try-again')).dispatch, null)
  assert.equal(code(await state.tool('handoff.assign', args, reader)), 403)
})

test('Due work, waiting for a speaker and an unprepared change stay distinct, even after a contribution arrives', async t => {
  const { state, action, current, write, page, offer } = await lab(t)
  const late = action('missed-1', { dueAt: '2026-03-03T00:00:00Z' })
  const speaker = action('speaker-2', {
    reservedAct: 'attestation', reservedActor: offer.email, reservedChannel: 'private-portal',
    reservedStep: 'private-step', reservedReason: 'private-reason', reservedEvidence: 'private-proof',
  })
  const changed = action('changed-3')
  await late.start()
  await speaker.start()
  await changed.start()
  const find = async id => (await page()).cases.find(row => row.caseId === id)
  assert.equal((await find('speaker-2')).state, 'needs_contribution')
  assert.equal((await speaker.assign()).state, 'waiting_for_contribution')
  Object.assign(changed.plan, { revision: 'private-revision@example.test', disposition: 'banned', reason: 'private-no-send' })
  await changed.sync()
  const revision = await current()
  await state.reopen()
  const before = await page({ limit: 2 })
  assert.equal(before.nextOffset, 2)
  assert.deepEqual(before.cases, [
    { caseId: 'missed-1', dueAt: '2026-03-03T00:00:00.000Z', overdue: true, planChanged: false,
      state: 'needs_contact_check', waitingForContribution: false, nextTool: 'rattan.handoff.sync' },
    { caseId: 'changed-3', dueAt, overdue: false, planChanged: true,
      state: 'plan_changed', nextTool: 'rattan.handoff.prepare' },
  ])
  const next = await page({ limit: 2, offset: before.nextOffset }, revision)
  assert.equal(next.nextOffset, null)
  const waiting = { caseId: 'speaker-2', dueAt, overdue: false, planChanged: false,
    state: 'waiting_for_contribution', waitingForContribution: true, nextTool: 'rattan.handoff.sync' }
  assert.deepEqual(next.cases, [waiting])
  assert.equal(await current(), revision)
  t.diagnostic(JSON.stringify({ revision, first: before.cases, next: next.cases }))
  speaker.observe('wrong-speaker', 'contributed', { actor: 'other@example.test' })
  speaker.observe('speaker-proof', 'contributed', { actor: offer.email })
  await speaker.sync()
  const wrong = await state.tool('handoff.record_outcome', { data: { caseId: 'speaker-2', evidenceId: 'wrong-speaker' },
    revision: await current(), idempotency_key: 'wrong-speaker' })
  assert.equal(code(wrong), 'invalid_arguments')
  assert.deepEqual(await find('speaker-2'), waiting)
  assert.equal((await speaker.record('speaker-proof')).outcome, 'contributed')
  assert.deepEqual(await find('speaker-2'), { ...waiting, state: 'prepared', waitingForContribution: false,
    nextTool: 'rattan.handoff.prepare' })
  assert.equal((await changed.prepare()).state, 'skipped')
  assert.equal((await find('changed-3')).state, 'skipped')
  assert.equal((await find('changed-3')).nextTool, null)
  assert.equal((await changed.assign('try-banned')).dispatch, null)
  await write('partner.set_membership', { id: offer.partnerId, endedAt: new Date().toISOString(), evidence: 'private-end' })
  assert.equal((await find('speaker-2')).state, 'blocked')
  assert.equal((await find('speaker-2')).nextTool, null)
  assert.equal((await speaker.assign('try-ended')).dispatch, null)
})

test('Unsafe IDs stay opaque. Terminal absence still requires a fresh check and current authority', async t => {
  const { state, action, page } = await lab(t)
  const attemptId = 'private-note user@example.test https://example.test'
  const subject = action('123-456-7890', { revision: 'private-revision', reservedAct: 'provider_reserved',
    reservedActor: 'provider@example.test', reservedChannel: 'private-route', reservedStep: 'private-step',
    reservedReason: 'private-reason', reservedEvidence: 'private-reservation' })
  await subject.start()
  assert.equal((await subject.assign(attemptId)).state, 'waiting_for_reserved_act')
  const [row] = (await page()).cases
  assert.equal(row.state, 'verify_original')
  assert.equal(row.attemptState, 'reserved')
  assert.match(row.caseId, /^~[a-f0-9]{64}$/)
  assert.match(row.attemptId, /^~[a-f0-9]{64}$/)
  await state.reopen()
  assert.deepEqual((await page()).cases, [row])
  subject.observe('absent', 'absent', { attemptId })
  await subject.sync()
  await subject.record('absent')
  assert.equal((await page()).cases[0].state, 'needs_contact_check')
  assert.equal((await subject.assign('retry')).dispatch, null)
  subject.observe('checked', 'contact_checked', { attemptId, contact: 'blocked', validUntil: dueAt })
  await subject.sync()
  await subject.record('checked')
  assert.equal((await page()).cases[0].state, 'needs_contact_check')
  assert.equal((await subject.assign('retry')).dispatch, null)
})
