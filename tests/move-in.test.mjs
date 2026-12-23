// Quillnest, an invented company, leaves Rewardful for Rattan on Saturday 1 November 2031 and runs its next week.
// The agent works through the signed door. The owner's, a partner's and the old tool's own steps are marked.
// RATTAN_BUILT_WORKER=1 runs the emitted Worker. RATTAN_MOVE_TRACE=<file> keeps every call and answer.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { wholeSql } from '../scripts/whole-programme.mjs'
import { cutoff, inbox } from './moving-company/company.mjs'
import { byId, migrationId, moveIn, offering } from './moving-company/move.mjs'
import { savedBook } from './saved.mjs'
import { memberHome } from '../src/rattan/view/kit.ts'

const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0)

test('A company moves its running programme in one sitting and its next week pays everyone once', async t => {
  const { call, attempt, day, accept, store, world, rows, named, customer, sheet, funding, leave, live, termsId, stopped, routeChecks } = await moveIn(t)
  assert.equal(live.carried.partners, 60)
  assert.deepEqual([live.carried.links, live.carried.codes, live.carried.disputes], [routeChecks.length - 6, 6, 1])
  assert.deepEqual(live.endedButEarning, [])
  // What a stopped partner had already earned is named, because Rattan will not pay it.
  assert.deepEqual(live.owedAtSource, sheet.balances.filter(row => stopped.has(row.partnerId) && (row.dueCents || row.pendingCents))
    .map(({ partnerId, dueCents, pendingCents }) => ({ partnerId, dueCents, pendingCents })))
  assert.ok(live.owedAtSource.length)
  assert.deepEqual(live.noContact.toSorted(), inbox.noContact.map(row => named(row.name).id).toSorted())

  // What arrived equals what was there, partner by partner, on the live books.
  const left = new Set(leave.map(row => row.id)), claimOf = byId(rows.facts)
  const opening = await call('report.run', { mode: 'live', start: '2029-01-01T00:00:00Z', end: '2031-11-01T00:00:00Z' })
  assert.deepEqual(opening.exceptions.filter(row => row.code !== 'missing_or_ambiguous_first_decision' && row.code !== 'sale_without_effective_claim'), [])
  for (const expected of sheet.balances) {
    if (stopped.has(expected.partnerId)) continue
    const { balances } = opening.byPartner.find(row => row.partnerId === expected.partnerId)
    assert.deepEqual([balances.maturedOutstandingCents, balances.heldCents, balances.settledCents], [expected.dueCents, expected.pendingCents, expected.settledCents], expected.partnerId)
  }
  const arrived = byId(opening.facts)
  for (const fact of rows.facts.filter(row => !left.has(row.claimId) && row.kind === 'sale' && rows.entries.some(entry => entry.factId === row.id))) {
    assert.equal(arrived.get(fact.id)?.occurredAt, fact.occurredAt, fact.id)
    assert.equal(arrived.get(fact.id).cents, claimOf.get(fact.id).cents)
  }
  const { disputes } = await call('claim.disputes', {})
  assert.equal(disputes.length, 1)
  assert.equal(disputes[0].laterDecisionAt ?? null, null)
  assert.deepEqual([live.carried.dueCents, live.carried.heldCents, live.carried.settledCents],
    [opening.balances.maturedOutstandingCents, opening.balances.heldCents, opening.balances.settledCents])
  // Someone who asked to be left alone is not invited. A stopped partner has no link here.
  const quiet = named('Dana Whitlock')
  assert.match((await attempt('partner.invite', { id: 'welcome-dana', partnerId: quiet.id, name: quiet.name, email: quiet.email, role: 'finance', termsId, expiresAt: '2031-11-20T00:00:00Z' })).refused.reason, /asked not to be contacted/)
  assert.deepEqual((await call('portal.read_partner_view', { partnerId: named('Gus Hart').id, role: 'finance' })).links, [])

  // Monday 3 November. Weekend renewals, a buyer who clicked before the move, a buyer with an old code and last month's lead.
  await day('2031-11-03T17:00:00Z')
  const pay = (id, buyer, on, cents) => ({ id, saleId: id, kind: 'sale', customer: buyer, offering, occurredAt: on, mode: 'live', cents, evidence: 'stripe/' + id })
  const book = facts => call('source.reconcile', { facts })
  const credit = async (...ids) => { for (const saleId of ids) await call('claim.resolve', { saleId }); assert.deepEqual((await call('commission.reconcile', {})).issues, []) }
  const commissionOn = async saleId => sum((await call('commission.explain', { saleId })).lines, 'cents')
  const renewals = world.accounts.filter(row => !left.has('ref-' + row.referral) && !row.ownBusiness && row.partner.campaign !== 'reviews' && row.payments[0].cents < 100_000 && row.payments[0].at.slice(8, 16) < '03T17:00')
    .map((row, i) => ({ row, fact: pay('ch_renewal' + i, row.id, `2031-11-${row.payments[0].at.slice(8)}`, row.payments[0].cents) }))
  assert.ok(renewals.length > 3)
  const fresh = [pay('ch_click', 'cus_new_click', '2031-11-03T10:00:00Z', 4900), pay('ch_code', 'cus_new_code', '2031-11-03T11:00:00Z', 19900), pay('ch_lead', 'cus_lead000001', '2031-11-03T12:00:00Z', 19900)]
  await book([...renewals.map(item => item.fact), ...fresh])
  await call('tracking.observe', { kind: 'checkout', id: 'cs_click', saleId: 'ch_click', linkId: named('Søren Kjær').token, linkSource: 'click', clickedAt: '2031-10-25T07:30:00.000Z', consent: true, occurredAt: '2031-11-03T09:59:00Z', evidence: 'stripe/cs_click' })
  await call('tracking.observe', { kind: 'checkout', id: 'cs_code', saleId: 'ch_code', code: 'ZOE20', occurredAt: '2031-11-03T10:59:00Z', evidence: 'stripe/cs_code' })
  for (const saleId of ['ch_click', 'ch_code']) assert.equal((await call('tracking.inspect', { saleId })).status, 'attributed')
  await credit(...renewals.map(item => item.fact.id), ...fresh.map(fact => fact.id))
  for (const { row, fact } of renewals) {
    const rate = row.partner.campaign === 'creators' ? 0.3 : 0.2
    assert.equal(await commissionOn(fact.id), Math.round(fact.cents * rate), row.name)
  }
  const who = async saleId => (await call('commission.explain', { saleId })).lines[0].partnerId
  assert.deepEqual([await who('ch_click'), await who('ch_code'), await who('ch_lead')], ['Søren Kjær', 'Zoë Müller', 'Anaïs Lefèvre'].map(name => named(name).id))
  // The first payment sent again, as a careful agent might, changes nothing.
  const known = rows.facts[0]
  const resent = await attempt('source.reconcile', { facts: [pay(known.id, known.customer, known.occurredAt, known.cents)] })
  assert.equal(resent.refused, undefined)
  await credit()
  assert.equal(await commissionOn(known.id), rows.entries.find(row => row.factId === known.id).cents)

  // Tuesday. A pending sale is refunded in full and a sale paid out months ago is refunded in part.
  await day('2031-11-04T17:00:00Z')
  const refund = (id, row, payment, cents) => ({ ...pay(id, row.id, '2031-11-04T09:00:00Z', cents), saleId: payment.id, kind: 'refund' })
  const pending = customer('Café Señor Ñandú'), older = world.accounts.find(row => row.partner.campaign === 'standard' && !stopped.has(row.partner.id) && row.payments[0].cents === 19900 && row.payments[0].at < '2031-08-01')
  await book([refund('re_pending', pending, pending.payments[0], 14925), refund('re_older', older, older.payments[0], 9950)])
  await credit()
  assert.equal(await commissionOn(pending.payments[0].id), 0)
  assert.equal(await commissionOn(older.payments[0].id), 1990)

  // Wednesday. OLD TOOL. Rewardful's last run goes out. One PayPal payment comes back.
  await day('2031-11-05T18:00:00Z')
  assert.deepEqual(new Map(live.awaitingIncumbent.map(row => [row.partnerId, row.cents])), new Map(world.payouts.filter(row => !row.paidAt && !stopped.has(row.partner.id)).map(row => [row.partner.id, row.amount])))
  const [returned, ...paid] = live.awaitingIncumbent
  const early = await attempt('payout.prepare', { id: 'too-early', partnerId: returned.partnerId, mode: 'live', cutoff })
  assert.match(early.refused.reason, /unresolved transfer|nothing/i)
  for (const { partnerId, batchId, cents, evidence } of paid) {
    await call('payout.record_receipts', { id: 'october-' + partnerId, batchId, status: 'settled', cents, evidence, occurredAt: '2031-11-05T15:00:00Z' })
  }
  await call('payout.record_receipts', { id: 'october-returned', batchId: returned.batchId, status: 'failed', cents: 0, evidence: returned.evidence, occurredAt: '2031-11-05T16:00:00Z' })

  // Thursday. A partner is welcomed. PARTNER. They accept in their own session and see their old link and history.
  await day('2031-11-06T10:00:00Z')
  const zoe = named('Zoë Müller')
  await call('partner.invite', { id: 'welcome-zoe', partnerId: zoe.id, name: zoe.name, email: zoe.email, role: 'finance', termsId: byId(rows.partners).get(zoe.id).termsId, expiresAt: '2031-11-20T00:00:00Z' })
  await accept('welcome-zoe', byId(rows.partners).get(zoe.id).termsId)
  const view = await call('portal.read_partner_view', { partnerId: zoe.id, role: 'finance' })
  assert.ok(view.links.some(link => link.sharedUrl === 'https://quillnest.example/?via=zoe'))
  assert.equal(view.membership.acceptedAt, zoe.created)
  // Their page offers the link the company's website knows, not one that would lose the partner on the way.
  const page = memberHome(await savedBook(store.env.DB), { actor: zoe.email, role: 'finance', partnerId: zoe.id, now: '2031-11-06T10:00:00Z', origin: 'https://partners.quillnest.example' }, '1')
  assert.ok(page.includes('https://quillnest.example/?via=zoe'))
  for (const link of view.links.filter(link => link.sharedUrl)) assert.ok(!page.includes('/r/' + encodeURIComponent(link.id)))

  // Friday. Everything the week owes, prepared once. The returned payment is payable here and nobody else's October is.
  await day('2031-11-07T17:00:00Z')
  const prepare = partnerId => call('payout.prepare', { id: 'november-' + partnerId, partnerId, mode: 'live', cutoff })
  const again = await prepare(returned.partnerId)
  assert.equal(again.availableToSubmitCents, returned.cents)
  assert.equal((await prepare(paid[0].partnerId)).availableToSubmitCents, 0)
  const small = funding.find(row => row.owner === 'rattan')
  const kept = await prepare(small.partnerId)
  assert.equal(kept.availableToSubmitCents, 0)
  // OWNER. The bank sends the one returned payment again.
  await day('2031-11-07T18:00:00Z')
  await call('payout.record_receipts', { id: 'november-bank', batchId: 'november-' + returned.partnerId, status: 'settled', cents: returned.cents, evidence: 'bank/2031-11-07-1', occurredAt: '2031-11-07T17:59:00Z' })
  const close = await call('report.run', { mode: 'live' })
  const october = byId(live.awaitingIncumbent.map(row => ({ id: row.partnerId, ...row })))
  for (const { partnerId, settledCents } of sheet.balances.filter(row => !stopped.has(row.partnerId))) {
    assert.equal(close.byPartner.find(row => row.partnerId === partnerId).balances.settledCents, settledCents + (october.get(partnerId)?.cents ?? 0))
  }
  assert.ok(live.left.length > leave.length)
  assert.equal(store.outboundRequests ?? 0, 0)
})

test('A moved company can go back, and a misspelled field is named before anything changes', async t => {
  const { call, attempt, day, live, store, rows } = await moveIn(t)
  for (const name of ['partner.invite', 'partner.set_membership', 'tracking.observe', 'tracking.issue', 'tracking.map_code', 'tracking.inspect', 'handoff.sync',
    'claim.reconcile_shadow', 'migration.preview', 'migration.reconcile', 'migration.apply', 'migration.activate', 'migration.rollback']) {
    assert.match(JSON.stringify((await attempt(name, { evidnce: 'x' })).refused), /evidnce/, name)
  }
  assert.match(JSON.stringify((await attempt('migration.activate', { carry: { linkExpiresAt: 'x' } })).refused), /linkExpiresAt/)

  await day('2031-11-03T17:00:00Z')
  const checkout = (id, on) => call('tracking.observe', { kind: 'checkout', id, saleId: 'ch_' + id, code: 'ZOE20', occurredAt: on, evidence: 'stripe/' + id })
  const pay = (id, on) => call('source.reconcile', { facts: [{ id, saleId: id, kind: 'sale', customer: 'cus_' + id, offering, occurredAt: on, mode: 'live', cents: 4900, evidence: 'stripe/' + id }] })
  await pay('ch_kept', '2031-11-03T10:00:00Z')
  await checkout('kept', '2031-11-03T09:59:00Z')
  assert.equal((await call('tracking.inspect', { saleId: 'ch_kept' })).status, 'attributed')

  // OWNER. Rewardful is connected again at noon. It gets the one payment it missed, and Rattan stops earning and paying.
  const back = await call('migration.rollback', { migrationId, rollbackCutoff: '2031-11-03T12:00:00Z', rollbackEvidence: 'rewardful/reconnected', fundingEvidence: 'owner/rewardful-pays-again' })
  assert.deepEqual(back.sinceCutover.payments.map(row => row.id), ['ch_kept'])
  // Whoever restores the old links and balances reads whose they are.
  const nameOf = new Map(rows.partners.map(row => [row.id, row.name]))
  assert.ok(back.restore.length && back.funding.length)
  for (const row of [...back.restore, ...back.funding]) assert.equal(row.partnerName, nameOf.get(row.partnerId))
  await pay('ch_late', '2031-11-03T13:00:00Z')
  await checkout('late', '2031-11-03T12:59:00Z')
  assert.equal((await call('tracking.inspect', { saleId: 'ch_late' })).status, 'unattributed')
  const { partnerId, batchId } = live.awaitingIncumbent[0]
  const refused = (await attempt('payout.prepare', { id: 'after', partnerId, mode: 'live', cutoff })).refused
  assert.match(refused.reason, /went back to its old tool/)
  assert.match(refused.next, /Do not send this again\. The old tool pays/)
  // What is still owed reads as the old tool's on every page, and the partner's own view says so.
  const page = async path => (await store.request(new Request('https://rattan.test' + path, { headers: { cookie: store.cookie } }))).text()
  assert.match(await page('/app'), /Old tool pays[^]*The old tool pays \$[\d,.]+ of the outstanding balance/)
  const query = '?partner=' + partnerId
  assert.match(await page('/app' + query), /Left to the old tool/)
  for (const path of ['/app' + query + '&preview=1', '/app/payouts?batch=' + encodeURIComponent(batchId)]) assert.doesNotMatch(await page(path), />Outstanding/, path)
  assert.match((await call('portal.read_partner_view', { partnerId, role: 'finance' })).finance.balance.paidElsewhere, /went back to the tool it used before/)
})

const previous = process.env.RATTAN_BUILT_WORKER === '1' && process.env.RATTAN_BASE_WORKER
test('The previous release refuses a changed programme, takes it back whole and returns it with equal balances', { skip: !previous }, async t => {
  const { call, attempt, day, live, funding, store } = await moveIn(t)
  const db = () => store.env.DB
  const all = async () => (await db().prepare('SELECT * FROM rattan_revisions ORDER BY revision').all()).results
  const money = async () => {
    const { lines, batches, receipts, facts, decisions, partners } = await savedBook(db())
    return { lines, batches, receipts, facts, decisions, partners }
  }
  const report = () => call('report.run', { mode: 'live' })
  const pay = (id, occurredAt) => ({ id, saleId: id, kind: 'sale', customer: 'cus_' + id, offering, occurredAt, mode: 'live', cents: 4900, evidence: 'stripe/' + id })
  const own = funding.find(row => row.owner === 'rattan'), [paid, returned, open] = live.awaitingIncumbent
  await day('2031-11-03T17:00:00Z')
  await call('source.reconcile', { facts: [pay('ch_new', '2031-11-03T10:00:00Z')] })
  await call('payout.record_receipts', { id: 'returned', batchId: returned.batchId, status: 'failed', cents: 0, evidence: returned.evidence, occurredAt: '2031-11-02T15:00:00Z' })
  await call('payout.prepare', { id: 'here', partnerId: returned.partnerId, mode: 'live', cutoff })
  assert.equal((await call('payout.prepare', { id: 'small', partnerId: own.partnerId, mode: 'live', cutoff })).availableToSubmitCents, 0)
  const before = await money(), { balances, exceptions } = await report(), kept = await all()

  await store.reopen(previous)
  const refused = [['workspace.read'], ['report.run', { mode: 'live' }], ['source.reconcile', { facts: [pay('ch_lost', '2031-11-03T11:00:00Z')] }], ['commission.reconcile'],
    ['payout.prepare', { id: 'lost', partnerId: own.partnerId, mode: 'live', cutoff }], ['draft.save', { id: 'lost', programme: 'lost' }], ['migration.rollback', { migrationId, rollbackCutoff: '2031-11-03T12:00:00Z', rollbackEvidence: 'old/on', fundingEvidence: 'owner/old' }]]
  for (const [name, data] of refused) assert.ok((await attempt(name, data)).refused, name)
  assert.deepEqual(await all(), kept)
  // The command in scripts/whole-programme.mjs reads from the last whole revision only.
  const select = readFileSync(new URL('../scripts/whole-programme.mjs', import.meta.url), 'utf8').match(/--command "(SELECT [^"]+)"/)[1]
  const { results } = await db().prepare(select).all()
  await db().batch(wholeSql(results).split(/;\n/).filter(Boolean).map(statement => db().prepare(statement)))
  await day('2031-11-03T17:30:00Z')
  assert.deepEqual(await money(), before)
  const older = await report()
  assert.deepEqual(older.balances, balances)
  // It cannot read how a batch was prepared on the newer version, so it exports none and flags one that pays nothing.
  assert.deepEqual(older.exceptions, [...exceptions, { code: 'batch_not_reconciled', recordId: 'small', partnerId: own.partnerId }])
  // It goes on with the old tool's last payment and the batch prepared before.
  await call('payout.record_receipts', { id: 'october', batchId: paid.batchId, status: 'settled', cents: paid.cents, evidence: paid.evidence, occurredAt: '2031-11-02T15:00:00Z' })
  await call('payout.record_receipts', { id: 'bank', batchId: 'here', status: 'settled', cents: returned.cents, evidence: 'bank/1', occurredAt: '2031-11-03T17:10:00Z' })
  assert.match((await attempt('payout.prepare', { id: 'twice', partnerId: open.partnerId, mode: 'live', cutoff })).refused.reason, /unresolved/)
  assert.match((await attempt('payout.export', { id: 'here' })).refused.reason, /preparation/)
  const changed = await money(), settled = (await report()).balances

  await store.reopen()
  await day('2031-11-03T18:00:00Z')
  assert.deepEqual(await money(), changed)
  const newer = await report()
  assert.deepEqual([newer.balances, newer.exceptions], [settled, exceptions])
  assert.equal((await call('payout.export', { id: 'here' })).settledCents, returned.cents)
  await call('source.reconcile', { facts: [pay('ch_next', '2031-11-03T17:50:00Z')] })
  assert.deepEqual((await money()).facts.map(row => row.id).slice(-1), ['ch_next'])
  const { sinceCutover } = await call('migration.rollback', { migrationId, rollbackCutoff: '2031-11-03T17:55:00Z', rollbackEvidence: 'rewardful/on', fundingEvidence: 'owner/rewardful' })
  assert.deepEqual(sinceCutover.payments.map(row => row.id), ['ch_new', 'ch_next'])
  assert.deepEqual(sinceCutover.receipts.map(row => [row.id, row.cents]), [['bank', returned.cents]])
})
