// What a move must not get wrong once money is owed. Native commands on the invented company, then the door.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { differing } from '../src/rattan/agent/request/effect.ts'
import { outcome, requestWords } from '../src/rattan/agent/request/index.ts'
import { commands } from '../src/rattan/commands.ts'
import { openInvite } from '../src/rattan/membership/sign-in.ts'
import { emptyBook } from '../src/rattan/model.ts'
import { execute } from '../src/rattan/store.ts'
import { resolve } from '../src/rattan/tracking/index.ts'
import { heldPolicy } from './agent-signing.mjs'
import { installation } from './installation.mjs'
import { company, cutoff } from './moving-company/company.mjs'
import { billingRefunds, rewardfulExport } from './moving-company/export.mjs'
import { mapExport } from './moving-company/mapping.mjs'
import { holdToLimit, savedBook } from './saved.mjs'

const target = 'https://quillnest.example/', offering = 'quillnest', id = 'move'
const total = rows => rows.reduce((sum, row) => sum + row.cents, 0)
const publication = { eligibleCustomers: 'any', qualification: 'paid-sale', payoutSchedule: 'monthly', adjustmentRule: 'carry-forward', promotion: 'Facts only.' }

function programme() {
  const world = company(), { rows } = mapExport(rewardfulExport(world), billingRefunds(world))
  const stopped = new Set(rows.partners.filter(row => row.endedAt).map(row => row.id))
  const s = { world, rows, stopped, book: emptyBook(), now: '2031-11-01T09:00:00Z',
    leave: rows.claims.filter(row => stopped.has(row.partnerId)).map(row => ({ id: row.id, reason: 'Partner disabled' })) }
  s.run = async (name, data, who) => {
    const next = structuredClone(s.book)
    const ctx = { actor: 'owner@example.test', role: 'owner', now: s.now, origin: 'https://rattan.test', ...who }
    const result = await commands[name](next, structuredClone(data), ctx)
    if (s.db) {
      assert.deepEqual((await execute(s.db, commands, name, structuredClone(data), ctx, true)).result, result)
      assert.equal(JSON.stringify(await savedBook(s.db)), JSON.stringify(next))
    }
    s.book = next
    return result
  }
  s.preview = () => s.run('migration.preview', { migrationId: id, source: 'rewardful', sourceAccount: 'quillnest', snapshotId: 'one', cutoff, currency: 'USD', environment: 'live',
    snapshotEvidence: 'archive/one', authorityEvidence: 'owner/yes', rows, leave: s.leave, brief: true })
  s.activate = async ({ own = () => undefined, carry } = {}) => {
    s.looked = await s.preview()
    const { close } = s.book.extra.migration.find(row => row.id === id)
    const routeChecks = rows.routes.filter(row => row.disposition === 'transfer').map(row => ({ routeId: row.id, checkedAt: s.now, ownerEvidence: 'dns', testEvidence: 'site/' + row.id,
      observedKey: row.key, observedPartnerId: row.partnerId, observedOffering: offering, observedTarget: target, previousPartnerRef: row.partnerId, previousTarget: target, previousEvidence: 'old/' + row.id }))
    await s.run('migration.reconcile', { migrationId: id, reconciliationId: 'one', closeEvidence: 'finance/one', ...close, routeChecks })
    await s.run('migration.apply', { migrationId: id, reconciliationId: 'one' })
    for (const { campaign_version_id: _, evidence: _evidence, ...terms } of rows.terms) await s.run('programme.publish', { ...terms, ...publication })
    const last = new Set(world.payouts.filter(row => !row.paidAt).map(row => row.partner.id))
    const funding = close.balances.map(({ partnerId, dueCents }) => {
      const owner = own(partnerId) ?? (dueCents > 0 && !last.has(partnerId) && !stopped.has(partnerId) ? 'rattan' : 'incumbent')
      return { partnerId, dueCents, owner, evidence: 'old/last-run', ...(owner === 'rattan' && { incumbentExclusionEvidence: 'old/not-in-run' }) }
    })
    return (await s.run('migration.activate', { migrationId: id, reconciliationId: 'one', cutoff, observedAt: '2031-11-01T09:00:00Z', cutoffEvidence: 'old/off', futureFundingEvidence: 'owner/here',
      funding, carry: { evidence: 'owner/off', linksExpireAt: '2036-01-01T00:00:00Z', leave: s.leave, ...carry } })).live
  }
  s.fact = (fact, customer, occurredAt, cents, more) => ({ id: fact, saleId: fact, kind: 'sale', customer, offering, occurredAt, cents, mode: 'live', evidence: 'stripe/' + fact, ...more })
  s.record = (...facts) => s.run('source.reconcile', { facts })
  s.rollback = () => s.run('migration.rollback', { migrationId: id, rollbackCutoff: '2031-11-03T12:00:00Z', rollbackEvidence: 'old/on', fundingEvidence: 'owner/old-pays' })
  return s
}

test('A refund the old tool ignored stays ignored when a billing feed sends it again', async () => {
  const s = programme(), live = await s.activate()
  const kept = live.left.filter(row => row.payment && s.rows.facts.find(fact => fact.id === row.id).kind === 'refund')
  assert.equal(kept.length, 1)
  const refund = s.rows.facts.find(row => row.id === kept[0].id)
  const earned = () => total(s.book.lines.filter(line => line.saleId === refund.saleId))
  const before = earned()
  assert.ok(before > 0)
  s.now = '2031-11-03T17:00:00Z'
  const again = await s.record(s.fact(refund.id, refund.customer, refund.occurredAt, refund.cents, { saleId: refund.saleId, kind: 'refund' }))
  assert.deepEqual(again.pendingFactIds, [refund.id])
  await s.run('commission.reconcile', {})
  assert.equal(earned(), before)
  const { discrepancies } = await s.run('source.inspect', {})
  await assert.rejects(async () => s.run('source.inspect', { limit: 500 }), /limit is 1 to 200/)
  assert.deepEqual(discrepancies.items.map(row => [row.id, row.reason]), [[refund.id, 'left_at_previous_tool']])
})

test('Going back lists exactly what the old tool missed and pays no moved partner here', async () => {
  const s = programme()
  await s.run('programme.publish', { ...publication, id: 'other', programme: 'other', track: 'affiliate', offering: 'other-product', effectiveAt: '2029-01-01T00:00:00Z', windowDays: 30, holdDays: 0,
    renewalDays: 0, rateBps: 1000, bounty: 0, minimum: 0, disclosure: 'Paid link.', precedence: 'first', bountyRefund: 'full' })
  await s.record(s.fact('known_before', 'cus_known', '2031-10-30T10:00:00Z', 100))
  const live = await s.activate()
  s.now = '2031-11-03T17:00:00Z'
  await assert.rejects(s.record({ ...s.fact('typo', 'cus_typo', '2031-11-03T10:00:00Z', 100), cent: 100 }), /"cent"/)
  // The old tool has this payment already. Its customer stayed there.
  const stayed = s.rows.facts.find(row => row.claimId === s.leave[0].id)
  assert.ok(live.left.some(row => row.id === stayed.id && row.payment))
  await s.record(s.fact(stayed.id, stayed.customer, stayed.occurredAt, stayed.cents))
  assert.equal(s.book.facts.some(row => row.id === stayed.id), false)
  // A partner who had earned nothing sells once. Two records dated before the cutover arrive late.
  const partner = s.rows.partners.find(row => !row.endedAt && !s.book.lines.some(line => line.partnerId === row.id) && s.rows.routes.some(route => route.partnerId === row.id && route.disposition === 'transfer'))
  const route = s.rows.routes.find(row => row.partnerId === partner.id && row.disposition === 'transfer')
  const sold = s.rows.facts.find(row => row.kind === 'sale' && row.cents === 19900 && s.book.decisions.find(item => item.saleId === row.id)?.claimId)
  await s.record(s.fact('ch_new', 'cus_new', '2031-11-03T10:00:00Z', 199000), s.fact('ch_after', 'cus_after', '2031-11-03T13:00:00Z', 4900),
    s.fact('re_late', sold.customer, '2031-10-31T21:00:00Z', 1000, { saleId: sold.id, kind: 'refund' }), s.fact('ch_other', 'cus_other', '2031-11-02T00:00:00Z', 5000, { offering: 'other-product' }))
  await s.run('tracking.observe', { kind: 'checkout', id: 'cs_new', saleId: 'ch_new', linkId: route.id, linkSource: 'checkout', occurredAt: '2031-11-03T09:59:00Z', evidence: 'stripe/cs_new' })
  await s.run('tracking.inspect', { saleId: 'ch_new' })
  await s.run('claim.resolve', { saleId: 'ch_new' })
  await s.run('commission.reconcile', {})
  const [first] = live.awaitingIncumbent
  await s.run('payout.record_receipts', { id: 'old-tool-paid', batchId: first.batchId, status: 'settled', cents: first.cents, evidence: first.evidence, occurredAt: '2031-11-02T15:00:00Z' })
  await s.run('partner.invite', { id: 'late-offer', partnerId: partner.id, name: partner.name, email: 'late@example.test', role: 'finance', termsId: partner.termsId, expiresAt: '2031-11-10T00:00:00Z' })
  const offer = async () => (await s.run('partner.read', { inviteId: 'late-offer' })).source.status
  assert.equal(await offer(), 'open')
  const { sinceCutover } = await s.rollback()
  // Nothing more is paid here, so nobody can accept an offer that is still out.
  assert.equal(await offer(), 'revoked')
  assert.deepEqual(sinceCutover.payments.map(row => [row.id, row.partnerId]).sort(), [['ch_new', partner.id], ['re_late', s.rows.claims.find(row => row.id === sold.claimId).partnerId]])
  // The old tool made that payment itself.
  assert.deepEqual(sinceCutover.receipts, [])
  // The old tool pays this partner again, so ending it here ends only its place in Rattan.
  const { target, items } = await requestWords('partner.set_membership', '', { book: s.book, data: { id: partner.id, endedAt: '2031-11-03T15:00:00Z', evidence: 'letter' },
    ctx: { actor: 'owner@example.test', role: 'owner', now: s.now, origin: 'https://rattan.test' } })
  assert.match(target.name, /, its place in Rattan ends$/)
  assert.match(items[0], /place in Rattan only\. The old tool pays it, so end its account there too/)
  s.now = '2032-01-05T17:00:00Z'
  await assert.rejects(s.run('payout.prepare', { id: 'twice', partnerId: partner.id, mode: 'live', cutoff: '2032-01-04T00:00:00Z' }), /went back to its old tool/)
})

test('Going back names a payment made here with its partner, whatever its receipt is called', async () => {
  const s = programme(), live = await s.activate()
  const [first] = live.awaitingIncumbent
  s.now = '2031-11-02T17:00:00Z'
  await s.run('payout.record_receipts', { id: 'returned', batchId: first.batchId, status: 'failed', cents: 0, evidence: first.evidence, occurredAt: '2031-11-02T15:00:00Z' })
  await s.run('payout.prepare', { id: 'here', partnerId: first.partnerId, mode: 'live', cutoff })
  await s.run('payout.record_receipts', { id: id + '/bank-1', batchId: 'here', status: 'settled', cents: first.cents, evidence: 'bank/1', occurredAt: '2031-11-02T17:00:00Z' })
  s.now = '2031-11-03T17:00:00Z'
  const { receipts } = (await s.rollback()).sinceCutover
  assert.deepEqual(receipts.map(({ id: receipt, partnerId, cents }) => [receipt, partnerId, cents]), [[id + '/bank-1', first.partnerId, first.cents]])
  // The old tool marks single commissions as paid, so the list says which payments this money was for.
  const covered = receipts[0].covers
  assert.equal(covered.reduce((sum, row) => sum + row.commissionCents, 0), first.cents)
  assert.ok(covered.every(row => s.rows.facts.some(fact => fact.id === row.id)))
})

test('A balance the old tool pays is reserved whole or the move stops, and a small past payment stays paid', async () => {
  const look = programme()
  await look.preview()
  const [{ close }] = look.book.extra.migration
  const claimOf = new Map(look.rows.facts.map(row => [row.id, row.claimId])), paid = new Set(look.rows.settlements.map(row => row.entryId))
  // One claim stays behind and what is left of the partner's balance is under the payout minimum.
  let found
  for (const { partnerId, dueCents } of close.balances) {
    const { minimum } = look.rows.terms.find(row => row.id === look.rows.partners.find(item => item.id === partnerId).termsId)
    const due = look.rows.entries.filter(row => row.partnerId === partnerId && row.status === 'due' && !paid.has(row.id))
    const claim = [...new Set(due.map(row => claimOf.get(row.factId)))].find(claimId => {
      const rest = dueCents - total(due.filter(row => claimOf.get(row.factId) === claimId))
      return rest > 0 && rest < minimum
    })
    if (claim && !look.stopped.has(partnerId)) { found = { partnerId, claim }; break }
  }
  assert.ok(found)
  const s = programme()
  s.leave.push({ id: found.claim, reason: 'Cancelled' })
  await assert.rejects(s.activate({ own: partnerId => partnerId === found.partnerId ? 'incumbent' : undefined }),
    error => /Nothing went live\. 1 to resolve: partner .* leaves part of its balance at the source/.test(error.message))
  assert.equal(s.book.partners.length, 0)
  // With all of that partner's claims left there the old tool settles everything.
  const whole = programme()
  whole.leave.push(...whole.rows.claims.filter(row => row.partnerId === found.partnerId).map(row => ({ id: row.id, reason: 'Settled there' })))
  const live = await whole.activate({ own: partnerId => partnerId === found.partnerId ? 'incumbent' : undefined })
  const left = live.owedAtSource.find(row => row.partnerId === found.partnerId)
  assert.ok(left.dueCents > 0)
  whole.now = '2031-11-03T17:00:00Z'
  // The owner pays all but one cent of it by hand. The way back names that payment and the cent.
  const there = left.dueCents + left.pendingCents, at = '2031-11-03T16:00:00.000Z', name = whole.rows.partners.find(row => row.id === found.partnerId).name
  const byHand = cents => whole.run('payout.prepare', { id: 'by-hand', partnerId: found.partnerId, mode: 'live', paid: { cents, evidence: 'bank/by-hand', occurredAt: at } })
  await assert.rejects(async () => byHand(there + 1), /more than this partner is owed\. USD 0\.00 was earned here and open on that day and USD .* is open at the old tool/)
  assert.deepEqual((await byHand(there - 1)).paidAtOldTool, { cents: there - 1, stillOpenCents: 1 })
  const { owed, paidByHand } = (await whole.rollback()).sinceCutover
  assert.deepEqual(paidByHand, [{ batchId: 'by-hand', partnerId: found.partnerId, partnerName: name, cents: there - 1, occurredAt: at }])
  assert.deepEqual(owed.find(row => row.partnerId === found.partnerId), { partnerId: found.partnerId, partnerName: name, owedCents: 0, leftThereCents: 1 })
})

test('A refund the old tool took off a later payment is not taken off again here', async () => {
  const s = programme(), entries = new Map(s.rows.entries.map(row => [row.id, row])), payouts = new Map()
  for (const row of s.rows.settlements.filter(row => row.status === 'settled')) {
    const { partnerId } = entries.get(row.entryId), key = partnerId + row.occurredAt
    payouts.set(key, [...payouts.get(key) ?? [], { ...row, partnerId }])
  }
  // A customer gets its money back after the partner was paid. The next payment was sent smaller by exactly that.
  let first, later
  for (const early of payouts.values()) for (const late of payouts.values()) for (const row of early) {
    const entry = entries.get(row.entryId)
    if (!first && late[0].partnerId === row.partnerId && late[0].occurredAt > row.occurredAt && total(late) > entry.cents && row.cents === entry.cents && entry.factId &&
      !s.stopped.has(row.partnerId) && !s.rows.facts.some(fact => fact.kind === 'refund' && fact.saleId === entry.factId)) [first, later] = [entry, late]
  }
  assert.ok(first)
  const { partnerId } = first, sale = s.rows.facts.find(row => row.id === first.factId), at = later[0].occurredAt
  const before = await programme().activate()
  s.rows.facts.push({ ...sale, payment_event_id: 'late_refund', id: 'late_refund', kind: 'refund', occurredAt: at, saleType: undefined, originalSaleId: undefined })
  s.rows.entries.push({ ...first, commission_id: 'late_back', id: 'late_back', factId: 'late_refund', occurredAt: at, cents: -first.cents, adjustsEntryId: first.id })
  const off = { ...s.rows.settlements.find(row => row.id === later[0].id), payout_allocation_id: 'late_off', id: 'late_off', entryId: 'late_back', cents: -first.cents }
  // Part of a refund, or the same one twice, would leave the books and the bank apart.
  for (const wrong of [[{ ...off, cents: 1 - first.cents }], [off, { ...off, payout_allocation_id: 'again', id: 'again' }]]) {
    s.rows.settlements.push(...wrong)
    assert.match((await s.preview()).issues.map(row => row.reason).join(), /exactly its cents, once/)
    s.rows.settlements.splice(-wrong.length)
  }
  s.rows.settlements.push(off)
  const live = await s.activate()
  assert.deepEqual([live.carried.dueCents, live.carried.heldCents], [before.carried.dueCents, before.carried.heldCents])
  const batch = s.book.batches.find(row => row.partnerId === partnerId && row.mode === 'live' && row.cutoff === new Date(at).toISOString())
  assert.equal(s.book.receipts.find(row => row.batchId === batch.id).cents, total(later) - first.cents)
})

test('A request to move or to go back lasts through a day and another programme’s sale, and ends when a sum in it changes', async () => {
  const s = programme(), { run } = s, asked = {}
  await run('programme.publish', { ...publication, id: 'other', programme: 'other', track: 'affiliate', offering: 'other-product', effectiveAt: '2029-01-01T00:00:00Z', windowDays: 30, holdDays: 0,
    renewalDays: 0, rateBps: 1000, bounty: 0, minimum: 0, disclosure: 'Paid link.', precedence: 'first', bountyRefund: 'full' })
  s.run = async (name, data) => {
    asked[name] = { book: s.book, data }
    return run(name, data)
  }
  await s.activate()
  s.now = '2031-11-03T17:00:00Z'
  await s.rollback()
  const at = (name, now, book = asked[name].book) => outcome(name, name, { book, data: asked[name].data, ctx: { actor: 'owner@example.test', role: 'owner', now, origin: 'https://rattan.test' } })
  const met = async (name, now, ...facts) => {
    const book = structuredClone(asked[name].book)
    await commands['source.reconcile'](book, { facts }, { actor: 'owner@example.test', role: 'owner', now, origin: 'https://rattan.test' })
    return at(name, now, book)
  }
  const other = s.fact('ch_other', 'cus_other', '2031-11-02T00:00:00Z', 5000, { offering: 'other-product' })
  for (const name of ['migration.activate', 'migration.rollback']) {
    const then = await at(name, '2031-11-03T17:00:00Z')
    assert.deepEqual((await at(name, '2031-11-05T17:00:00Z')).said, then.said, name)
    const now = await met(name, '2031-11-03T17:00:00Z', other)
    assert.deepEqual([now.said, differing(then.effect, now.effect)], [then.said, []], name)
  }
  // A refund to a customer of a moved partner lowers what the old tool has to pay.
  const { sold, partner } = s.book.lines.flatMap(line => s.stopped.has(line.partnerId) || line.cents <= 0 ? [] : [{ sold: s.book.facts.find(row => row.id === line.saleId), partner: line.partnerId }])[0]
  const then = await at('migration.rollback', '2031-11-03T17:00:00Z')
  const now = await met('migration.rollback', '2031-11-03T17:00:00Z', s.fact('re_new', sold.customer, '2031-11-02T00:00:00Z', 1000, { saleId: sold.id, kind: 'refund' }))
  const name = s.book.partners.find(row => row.id === partner).name, own = ({ said }) => said.filter(line => line.startsWith(name + ': '))
  assert.notDeepEqual(own(now), own(then))
})

test('A move whose links could not last stops before anything is live', async () => {
  const s = programme()
  await assert.rejects(s.activate({ carry: { linksExpireAt: '2031-10-01T00:00:00Z' } }), /linksExpireAt has passed/)
  assert.deepEqual([s.book.partners.length, s.book.lines.length, s.book.extra.migration[0].activation], [0, 0, undefined])
})

test('A move past the size of one row goes live, pays and goes back with the same money, every step saved', async t => {
  const small = programme(), large = programme()
  large.db = (await installation(t)).env.DB
  await holdToLimit(large.db)
  await execute(large.db, { fill: book => { book.extra.padding = [{ text: 'x'.repeat(900_000) }] } }, 'fill', {}, { actor: 'owner@example.test', role: 'owner', now: large.now }, true)
  large.book = await savedBook(large.db)
  const money = []
  for (const s of [small, large]) {
    const live = await s.activate(), [first] = live.awaitingIncumbent
    assert.deepEqual([s.looked.carry.ready, s.looked.carry.storage], [true, undefined])
    s.now = '2031-11-02T17:00:00Z'
    await s.run('payout.record_receipts', { id: 'returned', batchId: first.batchId, status: 'failed', cents: 0, evidence: first.evidence, occurredAt: '2031-11-02T15:00:00Z' })
    await s.run('payout.prepare', { id: 'here', partnerId: first.partnerId, mode: 'live', cutoff })
    await s.run('payout.record_receipts', { id: 'bank', batchId: 'here', status: 'settled', cents: first.cents, evidence: 'bank/1', occurredAt: '2031-11-02T17:00:00Z' })
    await s.record(s.fact('ch_new', 'cus_new', '2031-11-02T10:00:00Z', 19900))
    s.now = '2031-11-03T17:00:00Z'
    const back = await s.rollback(), { lines, batches, receipts, decisions, facts } = s.book
    money.push({ live, back, lines, batches, receipts, decisions, facts })
  }
  assert.deepEqual(money[1], money[0])
  assert.ok(Buffer.byteLength(JSON.stringify(large.book)) > 2_000_000)
})

test('Someone who asked for no contact is not invited under another ID or through an earlier offer', async () => {
  const s = programme()
  const quiet = s.rows.partners.find(row => row.noContact)
  const { email: _, ...unnamed } = quiet
  const { rows } = s
  rows.partners[rows.partners.indexOf(quiet)] = unnamed
  assert.match((await s.preview()).issues[0].reason, /email/)
  rows.partners[rows.partners.indexOf(unnamed)] = quiet
  const [plan] = rows.terms
  await s.run('programme.publish', { ...publication, ...Object.fromEntries(Object.entries(plan).filter(([key]) => !['campaign_version_id', 'evidence'].includes(key))) })
  const offer = { name: quiet.name, email: quiet.email, role: 'finance', termsId: plan.id, expiresAt: '2031-11-20T00:00:00Z' }
  await s.run('partner.invite', { id: 'earlier', partnerId: 'earlier-id', ...offer })
  assert.ok(openInvite(s.book, 'earlier', s.now))
  await s.activate()
  assert.equal(openInvite(s.book, 'earlier', s.now), undefined)
  for (const [invite, partnerId] of [['by-id', quiet.id], ['by-address', 'someone-new'], ['earlier', 'earlier-id']]) {
    await assert.rejects(s.run('partner.invite', { id: invite, partnerId, ...offer, email: quiet.email.toUpperCase() }), /asked not to be contacted/)
  }
})

test('Going back names who left, who wants no mail, changed credit and money on its way, and closes what was opened here', async () => {
  const s = programme(), live = await s.activate(), quiet = s.rows.partners.filter(row => row.noContact)
  const [first, ...unrecorded] = live.awaitingIncumbent
  const active = s.rows.partners.filter(row => !s.stopped.has(row.id) && !quiet.includes(row))
  s.now = '2031-11-02T09:00:00Z'
  const link = await s.run('tracking.issue', { partnerId: active[0].id, url: target, expiresAt: '2036-01-01T00:00:00Z', requestId: 'here' })
  const offer = { role: 'finance', termsId: active[0].termsId, expiresAt: '2031-11-20T00:00:00Z' }
  await s.run('partner.invite', { id: 'newcomer', partnerId: 'newcomer', name: 'Newcomer', email: 'new@example.test', ...offer })
  // A customer from the move turns out to be the partner's own purchase.
  const own = s.book.claims.find(claim => s.book.lines.some(line => line.claimId === claim.id && line.cents > 0) && claim.partnerId !== first.partnerId && active.some(row => row.id === claim.partnerId))
  const bought = s.book.facts.filter(fact => fact.customer === own.customer && fact.kind === 'sale'), before = total(s.book.lines.filter(line => line.claimId === own.id))
  await s.run('claim.record', { id: 'own', claimId: own.id, status: 'declined', occurredAt: s.now, evidence: 'mail/own', exclusion: 'self_referral', since: own.occurredAt })
  for (const sale of bought) await s.run('claim.resolve', { saleId: sale.id })
  await s.run('commission.reconcile', {})
  // One payment of the old tool failed and left from here instead. Nobody knows yet whether it arrived, nor what became of the others.
  await s.run('payout.record_receipts', { id: 'failed', batchId: first.batchId, status: 'failed', cents: 0, evidence: first.evidence, occurredAt: s.now })
  const sent = await s.run('payout.prepare', { id: 'sent', partnerId: first.partnerId, mode: 'live', cutoff })
  await s.run('payout.record_receipts', { id: 'left', batchId: 'sent', status: 'submitted', cents: sent.cents, evidence: 'bank/left', occurredAt: s.now })

  s.now = '2031-11-03T17:00:00Z'
  const { sinceCutover: { ended, noContact, newLinks, corrected, onTheWay, owed } } = await s.rollback()
  assert.deepEqual(ended.map(row => [row.partnerId, row.leftBefore]).sort(), [...s.stopped].map(partnerId => [partnerId, true]).sort())
  assert.deepEqual(noContact, quiet.map(row => ({ partnerId: row.id, partnerName: row.name })))
  assert.deepEqual(newLinks.map(row => [row.partnerId, row.address, row.url]), [[active[0].id, link.href, target]])
  assert.ok(corrected.length && corrected.every(row => row.previousPartnerId === own.partnerId && row.partnerId === null && row.commissionCents === 0))
  assert.equal(corrected.reduce((sum, row) => sum + row.previousCommissionCents, 0), before)
  const waiting = unrecorded.map(row => [row.partnerId, row.batchId, row.cents])
  assert.deepEqual(onTheWay.map(row => [row.partnerId, row.batchId, row.cents]), [...waiting, [first.partnerId, 'sent', first.cents]])
  assert.ok(owed.find(row => row.partnerId === first.partnerId).owedCents >= sent.cents)

  // The address still opens the page. A sale by it earns nothing here, because the old tool pays this partner.
  assert.equal(resolve(s.book, link.id, s.now), target)
  await s.record(s.fact('after', 'cus_after', '2031-11-03T14:00:00Z', 4900))
  await s.run('tracking.observe', { kind: 'checkout', id: 'cs_after', saleId: 'after', linkId: link.id, linkSource: 'checkout', occurredAt: '2031-11-03T14:00:00Z', evidence: 'stripe/cs_after' })
  assert.equal((await s.run('tracking.inspect', { saleId: 'after' })).status, 'unattributed')
  await assert.rejects(s.run('tracking.issue', { partnerId: active[0].id, url: target, expiresAt: '2036-01-01T00:00:00Z', requestId: 'later' }), /went back to its old tool/)
  await assert.rejects(s.run('partner.invite', { id: 'later', partnerId: active[0].id, name: active[0].name, email: 'later@example.test', ...offer }), /went back to its old tool/)
  // Nor can someone new join with an offer from before the return.
  assert.equal((await s.run('partner.read', { inviteId: 'newcomer' })).source.status, 'revoked')
  await assert.rejects(s.run('partner.record_acceptance', { inviteId: 'newcomer', termsId: offer.termsId, evidence: 'assent' }, { actor: 'new@example.test', role: 'finance' }), /no longer open/)
  // Once the bank shows the transfer arrived, the fresh list takes it off what is owed.
  await s.run('payout.record_receipts', { id: 'arrived', batchId: 'sent', status: 'settled', cents: sent.cents, evidence: 'bank/left', occurredAt: s.now })
  const fresh = (await s.rollback()).sinceCutover
  assert.deepEqual([fresh.onTheWay.map(row => row.batchId), fresh.receipts.filter(row => row.status === 'settled').map(row => [row.id, row.cents])], [waiting.map(row => row[1]), [['arrived', first.cents]]])
})

test('An unknown field stops a new call before approval', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'rattan-held-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const built = process.env.RATTAN_BUILT_WORKER === '1'
  const s = await installation(t, join(dir, 'store'), built ? (await import('./worker.mjs')).workerStore : undefined)
  await s.adopt(heldPolicy())
  const pending = async () => (await (await s.send('/agents/api/approvals', undefined, { cookie: s.cookie })).json()).approvals
  const write = { data: { kind: 'destination', url: target, evidence: 'site/home', evidnce: 'typo' }, revision: 0, idempotency_key: 'held' }
  const refused = await s.tool('tracking.observe', write)
  assert.equal(refused._meta['com.runeditrun/error'].code, 'invalid_arguments')
  assert.match(refused.content[0].text, /evidnce/)
  assert.equal((await pending()).length, 0)
  // The corrected call keeps its key.
  const { evidnce: _, ...data } = write.data
  assert.equal((await s.tool('tracking.observe', { ...write, data })).resultType, 'input_required')
  // The published schema names the fields and stays open, because the door checks it before a saved outcome.
  const { tools } = await s.call('tools/list', {})
  const published = tools.find(tool => tool.name === 'rattan.tracking.observe').inputSchema.properties.data
  assert.ok(published.properties.evidence)
  assert.equal(published.additionalProperties, undefined)
})
