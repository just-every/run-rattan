import assert from 'node:assert/strict'
import test from 'node:test'
import { commands } from '../src/rattan/commands.ts'
import { emptyBook } from '../src/rattan/model.ts'
import { example, origin } from './close.mjs'

const owner = { actor: 'owner@example.test', role: 'owner', now: '2026-04-01T00:00:00Z', origin }
const close = { ...example, rate: '15', amount: '160', offset: '40' }

test('a second ID for the shadow refund stays visible before and after posting until withdrawn', async () => {
  let book = emptyBook()
  const run = (name, data = {}) => commands[name](book, data, owner)
  const { saleId, partnerId } = await run('claim.reconcile_shadow', close)
  const explain = () => run('commission.explain', { saleId })
  const report = (filters = {}) => run('report.run', { mode: 'shadow', ...filters })
  const original = explain().facts.find(row => row.kind === 'refund')
  await run('claim.reconcile_shadow', close)
  assert.equal(report().totals.netCommissionCents, 1800)
  assert.equal(run('commission.preview').refundNotices, undefined)

  const shop = { ...original, id: close.refund }
  const add = () => run('source.reconcile', { facts: [shop] })
  assert.equal(add().added, 1)
  assert.equal(add().added, 0)
  const before = structuredClone(book)
  const preview = run('commission.preview', { saleId })
  assert.deepEqual(preview.lines.map(line => line.cents), [-600])
  assert.deepEqual(preview.issues, [])
  const { refundNotices } = preview
  const [pair] = refundNotices.items
  assert.deepEqual([pair.saleId, pair.mode, pair.centsEach, pair.refundCount], [saleId, 'shadow', 4000, 2])
  assert.deepEqual(pair.refunds.map(row => row.factId).sort(), [original.id, shop.id].sort())
  assert.ok(pair.refunds.every(row => row.sharedEvidence && row.within24Hours))
  const changes = review => review.items[0].refunds.map(row => [row.factId, row.postedCommissionCents, row.pendingCommissionCents])
  assert.deepEqual(changes(refundNotices), [[shop.id, 0, -600], [original.id, -600, 0]])
  const billing = run('source.inspect').refundNotices
  assert.equal(billing.items[0].refundCount, 2)
  assert.deepEqual(report().refundNotices, billing)
  const scoped = report({ partnerId })
  assert.equal(scoped.refundCheck.references, 'withheld')
  assert.equal(scoped.refundNotices.items[0].refundCount, 2)
  assert.ok(scoped.refundNotices.items[0].refunds.every(row => row.within24Hours && !('sharedEvidence' in row)))
  assert.deepEqual(book, before)

  assert.deepEqual(run('commission.reconcile').lines, preview.lines)
  assert.deepEqual(run('commission.reconcile').lines, [])
  book = JSON.parse(JSON.stringify(book))
  const reopened = explain().refundNotices
  assert.deepEqual(changes(reopened), [[shop.id, -600, 0], [original.id, -600, 0]])
  assert.deepEqual(run('commission.preview').refundNotices, reopened)
  assert.equal(report().totals.netCommissionCents, 1200)
  const other = await run('claim.reconcile_shadow', { ...close, customer: 'other', sale: 'other', refund: 'other', agency: 'Other' })
  assert.equal(run('commission.preview', { saleId: other.saleId }).refundNotices, undefined)
  assert.equal(report({ partnerId: other.partnerId }).refundNotices, undefined)
  assert.equal(report({ partnerId: other.partnerId }).refundCheck.refundCount, 1)
  assert.equal(run('report.run').refundNotices, undefined)

  const history = explain().lines
  run('source.reconcile', { corrections: [{ id: shop.id, cents: 0, reason: 'One return', evidence: 'billing-check' }] })
  assert.equal(explain().refundNotices, undefined)
  assert.equal(report().refundNotices, undefined)
  assert.deepEqual(run('commission.reconcile').lines.map(line => line.cents), [600])
  assert.deepEqual(explain().lines.slice(0, history.length), history)
  assert.equal(report({ partnerId }).totals.netCommissionCents, 1800)
})

test('separate refunds close in time merit comparison only where both are visible', async () => {
  const book = emptyBook()
  const run = (name, data = {}) => commands[name](book, data, owner)
  const { saleId } = await run('claim.reconcile_shadow', close)
  const first = run('commission.explain', { saleId }).facts.find(row => row.kind === 'refund')
  const occurredAt = '2026-03-15T10:00:00.000Z'
  run('source.reconcile', { facts: [{ ...first, id: 'second', evidence: 'other-receipt', occurredAt }] })
  const { refundNotices } = run('commission.preview')
  assert.ok(refundNotices.items[0].refunds.every(row => row.within24Hours && !row.sharedEvidence))
  run('commission.reconcile')
  const returned = JSON.parse(JSON.stringify(book))
  const { facts } = commands['commission.explain'](returned, { saleId }, owner)
  assert.deepEqual(facts.filter(row => row.kind === 'refund').map(row => row.id).sort(), [first.id, 'second'].sort())
  assert.deepEqual(commands['commission.reconcile'](returned, {}, owner).lines, [])
  assert.equal(run('report.run', { mode: 'shadow' }).totals.netCommissionCents, 1200)
  assert.equal(run('report.run', { mode: 'shadow', start: occurredAt }).refundNotices, undefined)
  assert.equal(run('source.inspect', { to: occurredAt }).refundNotices, undefined)
})

test('a shared reference days apart belongs only to the mapped source that supplied it', async () => {
  const book = emptyBook()
  const run = (name, data) => commands[name](book, data, owner)
  const { saleId } = await run('claim.reconcile_shadow', close)
  const first = run('commission.explain', { saleId }).facts.find(row => row.kind === 'refund')
  for (const sourceId of ['journal', 'shop']) {
    run('source.configure', { sourceId, provider: 'mapped', mode: 'shadow' })
    const facts = ['20', '23'].map(day => ({
      ...first, id: 'return-' + day, occurredAt: '2026-03-' + day + 'T00:00:00Z',
      evidence: sourceId === 'journal' ? 'same-reference' : 'receipt-' + day,
    }))
    run('source.reconcile', { sourceId, facts })
  }
  const { refundNotices } = run('source.inspect', { sourceId: 'journal' })
  assert.equal(refundNotices.items[0].refundCount, 2)
  assert.ok(refundNotices.items[0].refunds.every(row => row.sharedEvidence && !row.within24Hours))
  assert.equal(run('source.inspect', { sourceId: 'shop' }).refundNotices, undefined)
})

test('company refund coverage follows visible activity even when a reference is the only signal', async () => {
  let book = emptyBook()
  const run = (name, data = {}) => commands[name](book, data, owner)
  const { saleId, partnerId } = await run('claim.reconcile_shadow', { ...example, amount: '200', rate: '20', offset: '30' })
  const explain = () => run('commission.explain', { saleId })
  const first = explain().facts.find(row => row.kind === 'refund')
  const second = { ...first, id: 'mapped-return', occurredAt: '2026-03-18T00:00:00.000Z' }
  const report = (filters = {}) => run('report.run', { mode: 'shadow', ...filters })
  const cohort = { start: '2026-03-01', end: '2026-03-20', outcomesThrough: '2026-03-31' }
  const limited = () => [report({ partnerId }), report(cohort), report({ ...cohort, partnerId })]

  const initial = JSON.stringify(book)
  run('source.reconcile', { facts: [{ ...second, evidence: 'separate-receipt' }] })
  run('commission.reconcile')
  const distinct = limited()
  assert.equal(report().refundNotices, undefined)
  assert.equal(report().refundCheck.references, 'included')

  book = JSON.parse(initial)
  run('source.reconcile', { facts: [second] })
  assert.equal(report({ partnerId }).refundCheck.refundCount, 2)
  assert.deepEqual(run('commission.reconcile').lines.map(row => row.cents), [-600])
  book = JSON.parse(JSON.stringify(book))
  const posted = structuredClone(book)
  const full = report()
  assert.equal(full.refundCheck.references, 'included')
  assert.equal(full.refundCheck.refundCount, 2)
  assert.deepEqual(full.refundNotices, run('source.inspect').refundNotices)
  assert.ok(full.refundNotices.items[0].refunds.every(row => row.sharedEvidence && !row.within24Hours))
  assert.deepEqual(explain().refundNotices.items[0].refunds.map(row => row.postedCommissionCents), [-600, -600])

  // Changing only the withheld reference cannot change any part of these answers.
  const shared = limited()
  assert.deepEqual(shared, distinct)
  for (const view of shared) {
    assert.equal(view.totals.netCommissionCents, 2800)
    assert.equal(view.refundCheck.refundCount, 2)
    assert.equal(view.refundCheck.references, 'withheld')
    assert.ok(view.refundCheck.next)
    assert.equal(view.refundNotices, undefined)
    assert.ok(view.facts.every(row => !('evidence' in row)))
    assert.ok(!JSON.stringify(view).includes(first.evidence))
  }
  for (const view of [report({ start: second.occurredAt }), report({ ...cohort, end: '2026-03-16' })]) {
    assert.equal(view.refundCheck.refundCount, 1)
    assert.equal(view.refundNotices, undefined)
  }
  assert.equal(run('report.run').refundCheck.refundCount, 0)
  assert.deepEqual(book, posted)

  run('source.reconcile', { corrections: [{ id: second.id, cents: 0, reason: 'One return', evidence: 'billing-check' }] })
  assert.equal(report().refundNotices, undefined)
  assert.equal(report({ partnerId }).refundCheck.refundCount, 1)
  assert.equal(report({ partnerId }).totals.netCommissionCents, 2800)
  assert.deepEqual(explain().pending.map(row => row.cents), [600])
  assert.deepEqual(run('commission.reconcile').lines.map(row => row.cents), [600])
  book = JSON.parse(JSON.stringify(book))
  assert.equal(report({ partnerId }).totals.netCommissionCents, 3400)
  assert.deepEqual(explain().lines.slice(0, posted.lines.length), posted.lines)
  assert.deepEqual(run('commission.reconcile').lines, [])
})
