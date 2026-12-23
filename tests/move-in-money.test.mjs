// What a move must not get wrong once money is owed. Native commands on the invented company, then the door.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { commands } from '../src/rattan/commands.ts'
import { openInvite } from '../src/rattan/membership/sign-in.ts'
import { emptyBook } from '../src/rattan/model.ts'
import { execute } from '../src/rattan/store.ts'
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
  s.run = async (name, data) => {
    const next = structuredClone(s.book)
    const ctx = { actor: 'owner@example.test', role: 'owner', now: s.now, origin: 'https://rattan.test' }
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
  const { sinceCutover } = await s.rollback()
  assert.deepEqual(sinceCutover.payments.map(row => [row.id, row.partnerId]).sort(), [['ch_new', partner.id], ['re_late', s.rows.claims.find(row => row.id === sold.claimId).partnerId]])
  // The old tool made that payment itself.
  assert.deepEqual(sinceCutover.receipts, [])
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
  assert.deepEqual((await whole.rollback()).sinceCutover.owed.find(row => row.partnerId === found.partnerId),
    { partnerId: found.partnerId, partnerName: whole.rows.partners.find(row => row.id === found.partnerId).name, owedCents: 0, leftThereCents: left.dueCents + left.pendingCents })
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

test('An unknown field stops a new call before approval and leaves a call an approval already holds alone', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'rattan-held-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const built = process.env.RATTAN_BUILT_WORKER === '1', previous = built && process.env.RATTAN_BASE_WORKER
  const s = await installation(t, join(dir, 'store'), built ? (await import('./worker.mjs')).workerStore : undefined)
  await s.adopt(heldPolicy())
  const pending = async () => (await (await s.send('/agents/api/approvals', undefined, { cookie: s.cookie })).json()).approvals
  const write = { data: { kind: 'destination', url: target, evidence: 'site/home', evidnce: 'typo' }, revision: 0, idempotency_key: 'held' }
  if (previous) {
    await s.reopen(previous)
    // From v0.1.28 the previous release refuses the misspelled field itself, so hold the corrected call.
    if ((await s.tool('tracking.observe', write)).resultType !== 'input_required') delete write.data.evidnce
    assert.equal((await s.tool('tracking.observe', write)).resultType, 'input_required')
    await s.reopen()
    // Asking again is the same held call. Approving it runs it once, and the same call then reads its outcome.
    assert.equal((await s.tool('tracking.observe', write)).resultType, 'input_required')
    const [held] = await pending()
    const { approval } = await (await s.send(`/agents/api/approvals/${held.id}/approve`, { revision: held.revision, summary_sha256: held.summary_sha256 }, { cookie: s.cookie })).json()
    assert.equal(approval.state, 'executed')
    const done = await s.tool('tracking.observe', write)
    assert.equal(done.structuredContent.revision, 1, JSON.stringify(done))
  }
  const count = (await pending()).length
  write.data.evidnce = 'typo'
  const refused = await s.tool('tracking.observe', { ...write, revision: previous ? 1 : 0, idempotency_key: 'new' })
  assert.equal(refused._meta['com.runeditrun/error'].code, 'invalid_arguments')
  assert.match(refused.content[0].text, /evidnce/)
  assert.equal((await pending()).length, count)
  // The corrected call keeps its key.
  const { evidnce: _, ...data } = write.data
  assert.equal((await s.tool('tracking.observe', { data, revision: previous ? 1 : 0, idempotency_key: 'new' })).resultType, 'input_required')
  // The published schema names the fields and stays open, because the door checks it before a saved outcome.
  const { tools } = await s.call('tools/list', {})
  const published = tools.find(tool => tool.name === 'rattan.tracking.observe').inputSchema.properties.data
  assert.ok(published.properties.evidence)
  assert.equal(published.additionalProperties, undefined)
})
