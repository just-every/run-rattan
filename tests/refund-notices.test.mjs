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
