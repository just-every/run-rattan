import assert from 'node:assert/strict'
import { test } from 'node:test'
import { example, post } from './close.mjs'
import { computers } from './computer.mjs'
import { at, lab } from './pipeline.mjs'

test('Submission time selects live introductions only, apart from drafts, registrations, applied imports and a native shadow close', async t => {
  const { state, current, claim, submit, report, write, programme, milestone } = await lab(t)
  const { evidence, ...draft } = claim('draft', '01')
  await write('claim.draft', draft)
  await write('claim.record', { ...claim('registered', '02'), kind: 'registration' })
  await write('claim.record', { ...claim('wrong-offer', '02'), offering: 'different' })
  const snapshot = await write('migration.preview', {
    migrationId: 'move', source: 'rewardful', sourceAccount: 'sample', snapshotId: 'old', currency: 'USD',
    environment: 'live', cutoff: at('31'), snapshotEvidence: 'private-export', authorityEvidence: 'private-import',
    rows: {
      terms: [{ ...programme, campaign_version_id: 'old-terms', effectiveAt: '2026-01-01T00:00:00Z', evidence }],
      partners: [{ id: 'legacy', affiliate_id: 'old-agency', name: 'private-agency', acceptedAt: at('01'), termsId: programme.id, evidence }],
      claims: [{ ...claim('imported', '03'), partnerId: 'legacy', termsId: programme.id, referral_id: 'old-claim', status: 'pending' }],
    },
  })
  assert.deepEqual(snapshot.issues, [])
  assert.equal(snapshot.rows.claims[0].kind, 'introduction')
  const selection = { migrationId: 'move', reconciliationId: 'checked' }
  const close = await write('migration.reconcile', { ...selection, closeEvidence: 'private-check', periods: [], routeChecks: [],
    balances: [{ partnerId: 'legacy', dueCents: 0, pendingCents: 0, providerHeldCents: 0, settledCents: 0, unresolvedReceipts: 0 }] })
  assert.ok(close.matched)
  assert.ok((await write('migration.apply', selection)).applied)
  const shadow = await state.request(post('/app/import', state.cookie, { ...example, revision: await current() }))
  assert.equal(shadow.status, 303)
  assert.match(shadow.headers.get('location'), /mode=shadow/)
  assert.deepEqual((await report()).introductions, [])
  const original = await write('claim.record', claim('live', '03'), undefined, await current())
  assert.deepEqual(await submit('live', '03'), original)
  await milestone('live', 'progress', 'qualified', '31')
  const page = await report({ start: at('03'), end: '2026-03-03T00:00:00Z' })
  assert.equal(page.mode, 'live')
  assert.equal(page.introductions.length, 1)
  const [only] = page.introductions
  assert.equal(only.claimId, 'live')
  assert.equal(only.recordedAt, original.recordedAt)
  assert.ok(original.recordedAt > page.cutoff)
  assert.equal(only.latestMilestone.occurredAt, at('31'))
  assert.deepEqual((await report({ start: at('04') })).introductions, [])
  const open = await report({ start: at('03'), end: '9999-12-31' })
  assert.equal(open.cutoff, open.asOf)
})

test('A native partner dispute marks only its own live introduction. A simulated dispute and a shared account do not', async t => {
  const { state, offer, claim, submit, report, write, current } = await lab(t)
  const { partner } = await computers(state)
  const partnerId = offer.partnerId
  const revision = async () => (await state.tool('partner.read', { data: { partnerId } },
    { ...partner.token, scope: 'rattan:partner:read' })).structuredContent.revision
  const data = claim('studio-2', '02', partnerId)
  const own = await write('claim.record', data, { ...partner.token, scope: 'rattan:claim:manage' }, await revision())
  assert.equal(own.recordedBy, offer.email)
  await submit('desk-1', '02')
  const facts = ['live', 'test'].map(mode => ({
    id: 'private-' + mode, saleId: 'private-' + mode, mode, kind: 'sale', customer: data.customer, offering: data.offering,
    occurredAt: at('04'), cents: 700, evidence: 'private-fact',
  }))
  await write('source.reconcile', { facts })
  for (const { saleId } of facts) {
    const decision = await write('claim.resolve', { saleId })
    assert.ok(decision.considered.includes(own.id))
  }
  const dispute = async saleId => {
    const response = await state.request(post('/app/dispute', partner.cookie, {
      partnerId, saleId, claimId: own.id, evidence: 'private-contest', revision: await revision(),
    }))
    assert.equal(response.status, 200)
  }
  await dispute('private-test')
  assert.equal((await report()).pageTotals.noRecordedFollowThrough, 2)
  await dispute('private-live')
  const before = await current()
  const result = await report()
  assert.deepEqual(result.introductions.map(row => [row.claimId, row.disputeRecorded, row.status]), [
    ['desk-1', false, 'no_recorded_follow_through'], ['studio-2', true, 'contested'],
  ])
  assert.deepEqual(result.introductions.map(row => row.recordedBySubmitter), [false, true])
  assert.equal(result.pageTotals.contested, 1)
  assert.equal(await current(), before)
})

test('Only recorded terminal milestones close a claim. Conflicts stay visible and unsafe references remain private', async t => {
  const { state, submit, milestone, claim, write, join, report } = await lab(t)
  for (const status of ['declined', 'expired', 'lost']) {
    await submit('case-' + status, '01')
    await milestone('case-' + status, status, status, '02')
  }
  await submit('tie', '02')
  await milestone('tie', 'win', 'won', '05')
  await milestone('tie', 'loss', 'lost', '05', { occurredAt: '2026-03-05T00:00:00Z' })
  await submit('contradiction', '02')
  await milestone('contradiction', 'later', 'lost', '06')
  await milestone('contradiction', 'earlier', 'won', '05')
  await submit('reopened', '02')
  await milestone('reopened', 'end', 'expired', '05')
  await milestone('reopened', 'stage', 'stage', '07', { stage: 'private-stage' })
  await write('claim.record', { ...claim('transport', '03'), contactConsent: 'outreach' })
  await milestone('transport', '123-456-7890', 'transport', '04', {
    sender: 'sender@example.test', transportRef: 'private-message', transportStatus: 'unknown',
  })
  const partnerId = 'private-partner@example.test'
  const id = 'https://example.test/private-link'
  await join(partnerId, partnerId)
  await write('claim.record', { ...claim(id, '04'), partnerId, actor: partnerId, assignedActor: 'private-staff@example.test' })
  await milestone(id, 'www.example.test', 'stage', '08', { stage: 'won', assignedActor: 'private-next@example.test' })
  const page = await report()
  assert.deepEqual(page.pageTotals, { introductions: 8, noRecordedFollowThrough: 0, inProgress: 2, closed: 3, contested: 0, ambiguous: 3 })
  const byId = new Map(page.introductions.map(row => [row.claimId, row]))
  assert.deepEqual(byId.get('tie').conflict, { occurredAt: at('05'), milestoneIds: ['loss', 'win'] })
  assert.equal(byId.get('tie').latestMilestone, null)
  assert.equal(byId.get('contradiction').issue, 'conflicting_closures')
  assert.equal(byId.get('reopened').issue, 'activity_after_close')
  const transport = byId.get('transport').latestMilestone
  assert.equal(transport.status, 'transport')
  assert.equal(transport.transportStatus, 'unknown')
  const masked = page.introductions.at(-1)
  assert.equal(masked.latestMilestone.status, 'stage')
  assert.equal(masked.status, 'in_progress')
  for (const value of [masked.partnerId, masked.claimId, masked.latestMilestone.milestoneId, transport.milestoneId]) {
    assert.match(value, /^~[0-9a-f]{64}$/)
  }
  await state.reopen()
  assert.equal((await report()).introductions.at(-1).claimId, masked.claimId)
})
