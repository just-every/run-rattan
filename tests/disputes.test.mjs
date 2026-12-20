import assert from 'node:assert/strict'
import { test } from 'node:test'
import { example, post } from './close.mjs'
import { baseline, lab, reader, refused } from './disputes.mjs'

test('A returning manager finds a partner challenge to an affiliate code, verifies the original sale and sees the correction once', async t => {
  const { state, staff, write, join, programme, collect, resolve, claimId, dispute, page, read, explain, snapshot } = await lab(t)
  // Exercise an upgrade on the original store when the previous build is available.
  if (baseline) await state.reopen(baseline)
  const partnerId = 'affiliate'
  const termsId = 'terms-affiliate'
  await write('programme.publish', { ...programme, id: termsId, track: 'affiliate' })
  await join(partnerId, termsId, staff.ops.token.email, 'finance')
  const url = 'https://example.test/private-product'
  await write('tracking.observe', { kind: 'destination', url, evidence: 'private-page' })
  const link = await write('tracking.issue', { partnerId, url, requestId: 'private-link', expiresAt: '2099-01-01T00:00:00Z' })
  const promo = 'private-promo'
  await write('tracking.observe', { kind: 'code', code: promo, evidence: 'private-offer' })
  await write('tracking.map_code', { id: link.id, code: promo })
  const sale = await collect('payment-408')
  const { saleId } = sale
  await write('tracking.observe', { kind: 'checkout', id: 'private-checkout', saleId, code: promo,
    occurredAt: sale.occurredAt, evidence: 'private-checkout' })
  const affiliate = await write('tracking.inspect', { saleId })
  assert.equal(affiliate.status, 'attributed')
  assert.equal((await resolve(saleId)).claimId, claimId)
  const own = await explain({ partnerId, saleId }, { ...staff.ops.token, scope: 'rattan:claim:read' })
  const args = { data: { partnerId, saleId, claimId: affiliate.claimId, evidence: 'private-contest' },
    revision: own.structuredContent.revision, idempotency_key: 'contest' }
  const submit = () => state.tool('claim.record_dispute', args, { ...staff.ops.token, scope: 'rattan:claim:manage' })
  const saved = (await submit()).structuredContent
  assert.equal(saved.result.actor, staff.ops.token.email)
  const other = await collect('payment-409')
  await resolve(other.saleId)
  await dispute(other.saleId)

  // The introduction report cannot find the affiliate. Start with no known IDs.
  const pipeline = await state.tool('report.pipeline', { data: { start: '2026-01-01' } }, { scope: 'rattan:report:pipeline' })
  assert.deepEqual(pipeline.structuredContent.result.introductions.map(row => row.claimId), [claimId])
  refused(await explain({}), 'invalid_arguments')
  if (baseline) {
    assert.deepEqual((await state.call('tools/list', {}, reader)).tools, [])
    refused(await read(), 400)
  }
  await state.reopen()
  const first = await page({ limit: 1 })
  const [challenge] = first.result.disputes
  assert.equal(first.result.nextOffset, 1)
  const { disputeRef } = challenge
  assert.deepEqual(challenge, { disputeRef, saleId, claimId: affiliate.claimId, claimKind: 'code',
    occurredAt: saved.result.occurredAt, laterDecisionAt: null })
  refused(await explain({ disputeRef }, reader), 403)
  const original = (await explain({ disputeRef })).structuredContent
  assert.equal(original.revision, first.revision)
  assert.deepEqual(original.result, (await explain({ saleId: challenge.saleId })).structuredContent.result)
  assert.equal(original.result.sale.id, saleId)
  assert.deepEqual(original.result.disputes, [saved.result])
  assert.equal(original.result.history.length, 1)
  const rest = { limit: 1, offset: first.result.nextOffset }
  const second = await page(rest, first.revision)
  assert.equal(second.result.disputes[0].saleId, other.saleId)
  assert.equal(second.result.disputes[0].claimKind, 'introduction')
  assert.equal(second.result.nextOffset, null)

  // A separate owner decision changes the review order. The old write receipt stays historical.
  const correction = { saleId, claimId: affiliate.claimId, evidenceId: affiliate.claimId }
  await write('claim.resolve', correction)
  const corrected = await snapshot()
  assert.deepEqual((await submit()).structuredContent, saved)
  refused(await read(rest, reader, first.revision), 'revision_conflict')
  const returned = await page()
  const [untouched, changed] = returned.result.disputes
  assert.deepEqual(untouched, second.result.disputes[0])
  const history = (await explain({ disputeRef })).structuredContent.result.history
  assert.equal(history.length, 2)
  assert.equal(history[1].evidenceId, affiliate.claimId)
  assert.ok(history[1].occurredAt > challenge.occurredAt)
  assert.deepEqual(changed, { ...challenge, laterDecisionAt: history[1].occurredAt })
  assert.equal(returned.result.disputes.length, 2)
  assert.deepEqual(returned.result.disputes.filter(row => row.laterDecisionAt === null), [untouched])
  refused(await state.tool('claim.resolve', { data: correction, revision: returned.revision, idempotency_key: 'repeat' }, reader), 403)
  assert.deepEqual(await snapshot(), corrected)
  t.diagnostic(JSON.stringify({ saleId, before: first.revision, nextOffset: first.result.nextOffset,
    disputedAt: challenge.occurredAt, after: returned.revision, laterDecisionAt: changed.laterDecisionAt,
    historyEntries: history.length, disputes: returned.result.disputes.length }))
})

test('Only partner challenges on live sales enter the list, separate from a shadow close, test history and billing reversals', async t => {
  const { state, collect, resolve, write, page, snapshot, dispute, explain, claimId } = await lab(t)
  const close = await state.request(post('/app/import', state.cookie, { ...example, revision: (await snapshot()).revision }))
  assert.equal(close.status, 303)
  assert.match(close.headers.get('location'), /mode=shadow/)
  for (const mode of ['shadow', 'test']) {
    const { saleId } = await collect('private-' + mode, mode)
    await resolve(saleId)
    await dispute(saleId)
    const { result } = (await explain({ saleId })).structuredContent
    assert.equal(result.sale.mode, mode)
    assert.equal(result.disputes[0].claimId, claimId)
  }
  const sale = await collect('live-1')
  const { saleId } = sale
  await resolve(saleId)
  const billing = kind => write('source.reconcile', { facts: [{ ...sale, id: 'private-' + kind, kind,
    occurredAt: new Date().toISOString(), evidence: 'private-adjustment' }] })
  await billing('dispute')
  const empty = (await page()).result
  assert.equal(empty.mode, 'live')
  assert.equal(empty.source, 'decision.disputes')
  assert.deepEqual(empty.disputes, [])
  await dispute(saleId)
  const first = (await page()).result.disputes
  assert.equal(first.length, 1)
  assert.equal(first[0].saleId, saleId)
  assert.equal(first[0].laterDecisionAt, null)
  await billing('won')
  await billing('refund')
  await resolve(saleId)
  // The same dispute, unchanged ruling and billing activity add no decision evidence.
  await dispute(saleId)
  assert.deepEqual((await page()).result.disputes, first)
  const decision = await write('claim.resolve', { saleId, claimId, evidenceId: claimId })
  assert.equal(decision.claimId, claimId)
  await dispute(saleId, 'private-new-question')
  const { result } = (await explain({ saleId })).structuredContent
  assert.equal(result.disputes.length, 2)
  const [newer, earlier] = (await page()).result.disputes
  assert.equal(newer.occurredAt, result.disputes[1].occurredAt)
  assert.equal(newer.laterDecisionAt, null)
  assert.notEqual(earlier.disputeRef, newer.disputeRef)
  assert.deepEqual(earlier, { ...first[0], laterDecisionAt: result.history[1].occurredAt })
})

test('A masked registration and sale remain comparison-only. An independent case link selects the exact sale after restart', async t => {
  const { state, staff, collect, resolve, write, page, dispute, explain, offer } =
    await lab(t, { claimId: '303-555-0115', kind: 'registration' })
  const sales = ['https://example.test/private-note', 'private-person@example.test', 'private prose', '800-555-0142']
  for (const id of sales) {
    await collect(id)
    await resolve(id)
    await dispute(id)
  }
  const { result } = await page()
  assert.doesNotMatch(JSON.stringify(result), /303-555|800-555|example\.test/)
  assert.equal(new Set(result.disputes.map(row => row.saleId)).size, sales.length)
  assert.equal(new Set(result.disputes.map(row => row.claimId)).size, 1)
  for (const [index, row] of result.disputes.entries()) {
    assert.equal(row.claimKind, 'registration')
    assert.match(row.claimId, /^~[0-9a-f]{64}$/)
    assert.match(row.saleId, /^~[0-9a-f]{64}$/)
    assert.equal((await explain({ disputeRef: row.disputeRef })).structuredContent.result.sale.id, sales[index])
  }
  const { disputeRef, saleId } = result.disputes[0]
  for (const input of [{ saleId }, { disputeRef: saleId }, { disputeRef: disputeRef + 'x' },
    { disputeRef, saleId: sales[1] }, { disputeRef, partnerId: offer.partnerId }]) {
    refused(await explain(input), 'invalid_arguments')
  }
  await write('partner.set_membership', { id: offer.partnerId, endedAt: new Date().toISOString(), evidence: 'private-end' })
  await state.reopen()
  assert.deepEqual((await page()).result.disputes, result.disputes)
  assert.equal((await explain({ disputeRef })).structuredContent.result.sale.id, sales[0])
  refused(await explain({ saleId: sales[0], partnerId: offer.partnerId }, staff.partner.token), 'forbidden')
  assert.equal((await state.request(new Request('https://rattan.test/app', { headers: { cookie: staff.partner.cookie } }))).status, 403)
})
