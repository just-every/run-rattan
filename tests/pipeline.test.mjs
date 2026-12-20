import assert from 'node:assert/strict'
import { test } from 'node:test'
import { at, lab, march, operation, reader } from './pipeline.mjs'
import { code } from './recruitment.mjs'

const baseline = process.env.RATTAN_BUILT_WORKER === '1' && process.env.RATTAN_BASE_WORKER

test('A signed sales read locates one untouched introduction, follows native CRM correction and keeps one row per submission', async t => {
  const { state, offer, submit, milestone, current, report } = await lab(t)
  const waiting = await submit('desk-1', '03')
  const worked = await submit('studio-2', '02', offer.partnerId)
  const ack = await milestone(worked.id, 'ack', 'acknowledged', '03')
  const revision = await current()
  const before = await report()
  assert.deepEqual(before.pageTotals, { introductions: 2, noRecordedFollowThrough: 1, inProgress: 1, closed: 0, contested: 0, ambiguous: 0 })
  const candidates = before.introductions.filter(row => row.status === 'no_recorded_follow_through')
  assert.equal(candidates.length, 1)
  const [untouched] = candidates
  const active = before.introductions.find(row => row.status === 'in_progress')
  assert.deepEqual(before.introductions.map(row => [row.partnerId, row.claimId, row.status]), [
    [offer.partnerId, 'studio-2', 'in_progress'], ['iris', 'desk-1', 'no_recorded_follow_through'],
  ])
  assert.equal(untouched.occurredAt, at('03'))
  assert.equal(untouched.recordedAt, waiting.recordedAt)
  assert.equal(untouched.ageDays, Math.floor((Date.parse(before.asOf) - Date.parse(at('03'))) / 86400000))
  assert.equal(untouched.latestMilestone, null)
  assert.equal(untouched.crm.status, 'unlinked')
  assert.deepEqual(active.latestMilestone, { milestoneId: 'ack', status: 'acknowledged', occurredAt: at('03'), recordedAt: ack.recordedAt })
  assert.equal(active.termsId, offer.termsId)
  const filters = { ...march, limit: 1 }
  const page = await report(filters)
  assert.equal(page.nextOffset, 1)
  const next = { data: { ...filters, offset: page.nextOffset }, revision }
  const end = await report(next.data, next.revision)
  assert.equal(end.nextOffset, null)
  assert.deepEqual([...page.introductions, ...end.introductions].map(row => row.claimId), [worked.id, waiting.id])
  assert.equal(await current(), revision)
  t.diagnostic(JSON.stringify({ name: 'rattan.' + operation, arguments: { data: march }, revision, asOf: before.asOf,
    before: before.pageTotals, waiting: untouched.claimId, next }))

  const claimId = untouched.claimId
  const find = page => page.introductions.find(row => row.claimId === claimId)
  const inspect = async () => (await state.tool('claim.read_crm', { data: { claimId } },
    { scope: 'rattan:claim:read' })).structuredContent.result
  await milestone(claimId, 'qualified', 'qualified', '04')
  const first = await report()
  assert.equal(first.pageTotals.inProgress, 2)
  assert.equal(find(first).latestMilestone.status, 'qualified')
  assert.equal(first.pageTotals.noRecordedFollowThrough, 0)
  const proof = ref => ({
    claimId, externalRef: ref, readBackRef: ref, readBackAt: new Date().toISOString(),
    deliveryEvidence: 'private-write-' + ref, readBackEvidence: 'private-read-' + ref,
  })
  const wrong = proof('https://crm.example.test/private-wrong')
  const args = { data: wrong, revision: await current(), idempotency_key: crypto.randomUUID() }
  const original = await state.tool('claim.link_crm', args)
  assert.equal(original.structuredContent.result.status, 'linked')
  const link = async data => {
    const r = await state.tool('claim.link_crm', { data, revision: await current(), idempotency_key: crypto.randomUUID() })
    assert.equal(code(r), undefined)
    return r.structuredContent.result
  }
  const correction = { claimId, expectedRef: wrong.externalRef, reason: 'private-account-mismatch' }
  assert.equal(find(await report()).crm.status, 'linked')
  await link({ ...correction, action: 'withdraw' })
  assert.equal(find(await report()).crm.status, 'withdrawn')
  assert.equal((await inspect()).current, null)
  const corrected = await link({ ...correction, ...proof('private-replacement'), action: 'correct' })
  assert.deepEqual((await state.tool('claim.link_crm', args)).structuredContent, original.structuredContent)
  const native = await inspect()
  assert.equal(native.current.externalRef, 'private-replacement')
  assert.equal(native.history.length, 3)
  const event = { id: 'winner', claimId, status: 'won', occurredAt: at('09'), evidence: 'private-outcome' }
  const record = async data => (await state.tool('claim.record', {
    data, revision: await current(), idempotency_key: crypto.randomUUID(),
  })).structuredContent
  const won = await record(event)
  assert.deepEqual(await record(event), won)
  await record({ ...event, id: 'early', status: 'stage', stage: 'private-demo', occurredAt: at('05') })
  const after = await report()
  const closed = find(after)
  assert.deepEqual(after.pageTotals, { ...before.pageTotals, noRecordedFollowThrough: 0, closed: 1 })
  assert.equal(closed.claimId, claimId)
  assert.equal(closed.status, 'closed')
  assert.equal(closed.milestoneCount, 3)
  assert.deepEqual(closed.latestMilestone, { milestoneId: 'winner', status: 'won', occurredAt: at('09'), recordedAt: won.result.recordedAt })
  assert.deepEqual(closed.crm, { status: 'linked', corrected: true, historyCount: 3,
    recordedAt: corrected.recordedAt, readBackAt: corrected.readBackAt })
  t.diagnostic(JSON.stringify({ asOf: after.asOf, after: after.pageTotals, latest: closed.latestMilestone, crm: closed.crm }))
  const saved = await current()
  if (baseline) {
    await state.reopen(baseline)
    const list = await state.call('tools/list', {}, reader)
    assert.ok(!list.tools.some(tool => tool.name === 'rattan.' + operation))
    const absent = await state.tool(operation, { data: march }, reader)
    assert.equal(absent.status, 400)
    assert.equal(absent.error.code, -32602)
    assert.deepEqual(await inspect(), native)
    assert.equal(await current(), saved)
  }
  await state.reopen()
  assert.deepEqual((await report()).introductions.map(({ ageDays, ...row }) => row),
    after.introductions.map(({ ageDays, ...row }) => row))
  assert.equal(await current(), saved)
})
