// An agency programme with levels moves in. One agency was promoted while it had paying customers.
import assert from 'node:assert/strict'
import test from 'node:test'
import { commands } from '../src/rattan/commands.ts'
import { requestWords } from '../src/rattan/agent/request/index.ts'
import { descriptions } from '../src/rattan/migration/guide.ts'
import { emptyBook } from '../src/rattan/model.ts'

const cutoff = '2026-12-31T23:59:59Z', id = 'move'
const plan = { track: 'agency', offering: 'payroll', effectiveAt: '2025-01-01T00:00:00Z', windowDays: 180, holdDays: 30, renewalDays: 364, bounty: 0, minimum: 500,
  precedence: 'introduction', bountyRefund: 'full', disclosure: 'We are paid for introductions.' }

function programme() {
  const terms = [['silver', 1500], ['gold', 2000]].map(([level, rateBps]) => ({ offer_version_key: 'grp_' + level, id: level, evidence: 'agreement/2025', programme: 'agencies-' + level, ...plan, rateBps }))
  const claims = [['c1', 'cus_1', '2026-07-01T00:00:00Z', 'silver'], ['c2', 'cus_2', '2026-09-20T00:00:00Z', 'gold']]
    .map(([key, customer, occurredAt, termsId]) => ({ customer_credit_key: key, id: key, evidence: 'deals/' + key, partnerId: 'marlow', customer, offering: 'payroll', kind: 'registration', occurredAt, actor: 'dev@example.com', termsId, status: 'approved' }))
  const paid = [['p1', 'c1', '2026-07-27T10:00:00Z', 5985], ['p2', 'c1', '2026-08-27T10:00:00Z', 5985], ['p3', 'c1', '2026-09-27T10:00:00Z', 7980], ['p4', 'c2', '2026-10-05T10:00:00Z', 7980]]
  const first = { c1: 'p1', c2: 'p4' }
  const facts = paid.map(([key, claimId, occurredAt]) => ({ transaction_event_key: key, id: key, evidence: 'billing/' + key, claimId, saleId: key, kind: 'sale', sourceMode: 'live', customer: claims.find(row => row.id === claimId).customer,
    offering: 'payroll', occurredAt, cents: 39900, ...(first[claimId] === key ? { saleType: 'first' } : { saleType: 'renewal', originalSaleId: first[claimId] }) }))
  const entries = paid.map(([key, , occurredAt, cents]) => ({ commission_key: 'rwd_' + key, id: 'rwd_' + key, evidence: 'rewards/' + key, partnerId: 'marlow', factId: key, occurredAt, cents, status: 'due' }))
  const s = { book: emptyBook(), now: '2027-01-04T09:00:00Z', rows: { terms, claims, facts, entries, settlements: [], routes: [],
    partners: [{ partner_key: 'part_1', id: 'marlow', evidence: 'agreement/marlow', name: 'Marlow', termsId: 'gold', acceptedAt: '2025-05-02T09:00:00Z' }],
    levels: [{ level_change_key: 'lvl_1', id: 'lvl_1', evidence: 'letter/2026-09-01', partnerId: 'marlow', previousTermsId: 'silver', termsId: 'gold', changedAt: '2026-09-01T00:00:00Z' }] } }
  s.run = async (name, data, who) => {
    const next = structuredClone(s.book)
    const result = await commands[name](next, structuredClone(data), { actor: 'owner@example.test', role: 'owner', now: s.now, origin: 'https://rattan.test', ...who })
    s.book = next
    return result
  }
  s.preview = rows => s.run('migration.preview', { migrationId: id, source: 'partnerstack', sourceAccount: 'payroll', snapshotId: 'one', cutoff, currency: 'USD', environment: 'live',
    snapshotEvidence: 'archive/one', authorityEvidence: 'owner/yes', rows: rows ?? s.rows, brief: true })
  s.goLive = async () => {
    const [{ close }] = s.book.extra.migration
    await s.run('migration.reconcile', { migrationId: id, reconciliationId: 'one', closeEvidence: 'invoices/2026', ...close, routeChecks: [] })
    await s.run('migration.apply', { migrationId: id, reconciliationId: 'one' })
    for (const { offer_version_key: _, evidence: _evidence, ...terms } of s.rows.terms) {
      await s.run('programme.publish', { ...terms, eligibleCustomers: 'new', qualification: 'paid-sale', payoutSchedule: 'monthly', adjustmentRule: 'carry-forward', promotion: 'Facts only.' })
    }
    return (await s.run('migration.activate', { migrationId: id, reconciliationId: 'one', cutoff, observedAt: s.now, cutoffEvidence: 'old/off', futureFundingEvidence: 'owner/here',
      funding: [{ partnerId: 'marlow', dueCents: 27930, owner: 'incumbent', evidence: 'old/last-run' }], carry: { evidence: 'owner/off', linksExpireAt: '2030-01-01T00:00:00Z' } })).live
  }
  return s
}

test('A promoted agency moves in once, keeps what each payment earned and goes on at its present level', async () => {
  const s = programme(), look = await s.preview()
  assert.deepEqual([look.issues, look.carry.problems, look.counts.levels], [[], [], 1])
  assert.equal((await s.goLive()).carried.dueCents, 27930)
  assert.equal(s.book.partners.length, 1)
  s.now = '2027-01-28T09:00:00Z'
  await s.run('source.reconcile', { facts: [{ id: 'p5', saleId: 'p5', kind: 'sale', customer: 'cus_1', offering: 'payroll', occurredAt: '2027-01-27T10:00:00Z', cents: 39900, mode: 'live', evidence: 'billing/p5' }] })
  await s.run('claim.resolve', { saleId: 'p5' })
  assert.deepEqual((await s.run('commission.reconcile', {})).lines.map(line => [line.termsId, line.cents]), [['gold', 7980]])
  assert.deepEqual((await s.run('report.run', { mode: 'live' })).exceptions, [])
})

test('The move names a partner whose only link stops with the old tool', async () => {
  const link = { route_key: 'grow', id: 'grow', evidence: 'links/grow', kind: 'vendor-link', key: 'https://grow.old.example/marlow', partnerId: 'marlow', termsId: 'gold', target: 'https://company.example/', disposition: 'retain', reason: 'vendor-hosted' }
  const s = programme()
  s.rows.routes.push(link)
  const look = await s.preview()
  assert.deepEqual([look.issues, look.carry.needsNewLink], [[], ['marlow']])
  assert.deepEqual((await s.goLive()).needsNewLink, ['marlow'])
  // A link on the company's own site goes on working.
  const own = programme()
  own.rows.routes.push(link, { ...link, route_key: 'own', id: 'own', kind: 'company-link', key: 'https://company.example/?via=marlow', disposition: 'transfer', reason: '' })
  assert.deepEqual((await own.preview()).carry.needsNewLink, [])
})

test('An open lead from the move earns when its payment keeps the customer the lead has', async () => {
  const s = programme()
  s.rows.claims.push({ ...s.rows.claims[1], customer_credit_key: 'deal_1', id: 'deal_1', evidence: 'deals/deal_1', customer: 'deal_1', occurredAt: '2026-11-26T10:00:00Z', status: 'pending' })
  await s.goLive(await s.preview())
  s.now = '2027-02-28T09:00:00Z'
  const facts = ['2027-01-19', '2027-02-19'].map(day => ({ id: day, saleId: day, kind: 'sale', customer: 'deal_1', offering: 'payroll', occurredAt: day + 'T10:00:00Z', cents: 10000, mode: 'live', evidence: 'billing/' + day }))
  await s.run('source.reconcile', { facts })
  for (const { id: saleId } of facts) assert.equal((await s.run('claim.resolve', { saleId })).claimId, 'deal_1')
  assert.deepEqual((await s.run('commission.reconcile', {})).lines.map(line => line.cents), [2000, 2000])
  assert.equal((await s.run('portal.read_partner_view', { partnerId: 'marlow', role: 'finance' })).claims.length, 3)
})

test('Going back names what each payment earned here, who changed level and who accepted new terms', async () => {
  const s = programme()
  await s.goLive(await s.preview())
  s.now = '2027-08-01T09:00:00Z'
  await s.run('partner.set_membership', { id: 'marlow', termsId: 'silver', changedAt: '2027-02-01T00:00:00Z', evidence: 'letter/silver' })
  // A lower share, for new customers only.
  const { publishedAt: _at, publishedBy: _by, ...silver } = s.book.terms.find(row => row.id === 'silver')
  await s.run('programme.publish', { ...silver, id: 'silver-12', rateBps: 1200, effectiveAt: '2027-08-15T00:00:00Z' })
  await s.run('partner.invite', { id: 'offer', partnerId: 'marlow', name: 'Marlow', email: 'dev@example.com', role: 'finance', termsId: 'silver-12', expiresAt: '2027-08-20T00:00:00Z' })
  await s.run('partner.record_acceptance', { inviteId: 'offer', termsId: 'silver-12', evidence: 'assent/marlow' }, { actor: 'dev@example.com', role: 'finance', partnerId: 'marlow' })
  const sale = (id, day) => ({ id, saleId: id, kind: 'sale', customer: 'cus_1', offering: 'payroll', occurredAt: day + 'T10:00:00Z', cents: 10000, mode: 'live', evidence: 'billing/' + id })
  await s.run('source.reconcile', { facts: [sale('in', '2027-02-10'), sale('over', '2027-07-27'), { ...sale('unknown', '2027-07-28'), customer: 'cus_new' }] })
  await s.run('claim.resolve', { saleId: 'in' })
  await s.run('claim.resolve', { saleId: 'over' })
  await s.run('partner.set_membership', { id: 'wren', name: 'Wren', termsId: 'silver', acceptedAt: '2027-04-01T00:00:00Z', evidence: 'agreement/wren', contacts: [{ email: 'wren@example.com', role: 'sales' }] })
  await s.run('claim.record', { id: 'wren-1', partnerId: 'wren', customer: 'cus_wren', offering: 'payroll', kind: 'introduction', occurredAt: '2027-04-10T00:00:00Z', actor: 'wren@example.com', evidence: 'mail/wren' })
  await s.run('source.reconcile', { facts: [{ ...sale('hers', '2027-04-15'), customer: 'cus_wren' }] })
  await s.run('claim.resolve', { saleId: 'hers' })
  // Terms for another product since then leave her sale here.
  s.book.terms.push({ ...s.book.terms.find(row => row.id === 'silver'), id: 'other', programme: 'other', offering: 'hr' })
  s.book.partners.find(row => row.id === 'wren').termsId = 'other'
  await s.run('partner.set_membership', { id: 'marlow', endedAt: '2027-08-01T09:00:00Z', laterPayments: 'none', evidence: 'letter/marlow' })
  const back = { migrationId: 'move', rollbackCutoff: '2027-08-01T09:00:00Z', rollbackEvidence: 'old/on', fundingEvidence: 'owner/old' }
  // The owner is asked with what is owed on that day, not with the sums agreed at the switch.
  const asked = await requestWords('migration.rollback', '', { book: s.book, data: back, ctx: { actor: 'owner@example.test', role: 'owner', now: s.now, origin: 'https://rattan.test' } })
  assert.deepEqual([asked.items.slice(1), asked.text], [['From Aug 1, 2027', 'Joined here, so the old tool does not know them and they stay here: Wren',
    'Owed up to Aug 1, 2027, for the old tool to pay once the payments since Dec 31, 2026 are entered there: USD 294.30 for 1 partner',
    'Part of that is already on its way and nobody has recorded whether it arrived. The old tool must not pay it as well, unless the bank shows it came back: USD 279.30 for 1 partner',
    'Left the programme, so they must not become active again in the old tool: Marlow'], 'Marlow: USD 294.30'])
  const { sinceCutover } = await s.run('migration.rollback', back)
  // The old tool has no account for a partner who joined here, so she is named apart and is still paid here.
  const [{ payments: [hers], ...wren }, ...others] = sinceCutover.joinedHere
  assert.deepEqual([wren, hers.id, hers.commissionCents, others], [{ partnerId: 'wren', partnerName: 'Wren', termsId: 'other', acceptedAt: '2027-04-01T00:00:00Z', owedCents: 1500 }, 'hers', 1500, []])
  await s.run('commission.reconcile', {})
  assert.equal((await s.run('payout.prepare', { id: 'wren-paid-here', partnerId: 'wren', mode: 'live', cutoff: '2027-08-01T00:00:00Z' })).cents, 1500)
  assert.deepEqual(sinceCutover.payments.map(row => [row.id, row.partnerId, row.commissionCents]), [['in', 'marlow', 1500], ['over', 'marlow', 0], ['unknown', null, null]])
  assert.deepEqual(sinceCutover.levels, [{ partnerId: 'marlow', partnerName: 'Marlow', previousTermsId: 'gold', previousProgramme: 'agencies-gold', termsId: 'silver', programme: 'agencies-silver', changedAt: '2027-02-01T00:00:00Z' }])
  assert.deepEqual(sinceCutover.newTerms, [{ partnerId: 'marlow', partnerName: 'Marlow', previousTermsId: 'silver', previousRateBps: 1500, termsId: 'silver-12', rateBps: 1200, from: '2027-08-15T00:00:00.000Z' }])
  // What was unpaid at the move and the one payment that earned since.
  assert.deepEqual(sinceCutover.owed, [{ partnerId: 'marlow', partnerName: 'Marlow', owedCents: 27930 + 1500, leftThereCents: 0 }])
  // The old tool goes on crediting a partner who left here, so the list names it.
  assert.deepEqual(sinceCutover.ended, [{ partnerId: 'marlow', partnerName: 'Marlow', endedAt: '2027-08-01T09:00:00Z', leftBefore: false, laterPayments: 'none' }])
})

test('A refund inside the hold moves in as the old tool shows it, still held', async () => {
  const s = programme(), sale = { ...s.rows.facts[3], transaction_event_key: 'p5', id: 'p5', saleId: 'p5', evidence: 'billing/p5', occurredAt: '2026-12-08T10:00:00Z', saleType: 'renewal', originalSaleId: 'p4' }
  const refund = { ...sale, transaction_event_key: 're5', id: 're5', evidence: 'billing/re5', kind: 'refund', occurredAt: '2026-12-14T10:00:00Z', cents: 9900, saleType: '', originalSaleId: '' }
  s.rows.facts.push(sale, refund)
  const entry = (id, cents, more) => ({ commission_key: 'rwd_' + id, id: 'rwd_' + id, evidence: 'rewards/' + id, partnerId: 'marlow', factId: id, cents, status: 'pending', ...more })
  s.rows.entries.push(entry('p5', 7980, { occurredAt: sale.occurredAt }), entry('re5', -1980, { occurredAt: refund.occurredAt, adjustsEntryId: 'rwd_p5' }))
  const look = await s.preview()
  assert.equal(look.droppedColumns.facts, undefined)
  assert.deepEqual([look.issues, look.carry.problems, s.book.extra.migration[0].close.balances[0].pendingCents], [[], [], 6000])
  const { carried } = await s.goLive()
  assert.deepEqual([carried.dueCents, carried.heldCents], [27930, 6000])
})

test('A small balance on the old tool’s last run is reserved and cannot be paid here as well', async () => {
  const s = programme()
  for (const terms of s.rows.terms) terms.minimum = 50000
  await s.preview()
  const { awaitingIncumbent: [last] } = await s.goLive()
  assert.equal(last.cents, 27930)
  // Whoever records the payment later finds its batch and evidence in the report.
  const { receipts: [open] } = await s.run('report.run', { mode: 'live' })
  assert.deepEqual([open.status, open.batchId, open.evidence], ['submitted', last.batchId, last.evidence])
  s.now = '2027-01-14T09:00:00Z'
  const again = await s.run('payout.prepare', { id: 'here', partnerId: 'marlow', mode: 'live', cutoff })
  assert.equal(again.cents, 0)
  await s.run('payout.record_receipts', { id: 'paid', batchId: last.batchId, status: 'settled', cents: last.cents, evidence: last.evidence, occurredAt: '2027-01-13T09:00:00Z' })
  assert.equal((await s.run('portal.read_partner_view', { partnerId: 'marlow', role: 'finance' })).finance.balance.outstandingCents, 0)
  // The bank sends it back and it is paid from here, on the same batch. Going back names that payment, or the old tool would pay it again.
  await s.run('payout.record_receipts', { id: 'came-back', batchId: last.batchId, status: 'returned', cents: last.cents, evidence: last.evidence, returnEvidence: 'bank/return', occurredAt: '2027-01-13T12:00:00Z' })
  const parts = [20000, last.cents - 20000]
  for (const [i, cents] of parts.entries()) await s.run('payout.record_receipts', { id: 'from-here-' + i, batchId: last.batchId, status: 'settled', cents, evidence: 'bank/' + i, occurredAt: `2027-01-14T08:0${i}:00Z` })
  const { sinceCutover: { receipts, owed } } = await s.run('migration.rollback', { migrationId: 'move', rollbackCutoff: s.now, rollbackEvidence: 'old/on', fundingEvidence: 'owner/old' })
  assert.deepEqual(receipts.map(row => [row.id, row.partnerId, row.partnerName, row.cents]), parts.map((cents, i) => ['from-here-' + i, 'marlow', 'Marlow', cents]))
  // Each part names only the commission it paid. Together they pay every commission once.
  assert.deepEqual(receipts.map(row => row.covers.reduce((sum, paid) => sum + paid.commissionCents, 0)), parts)
  const paid = {}
  for (const { id: payment, commissionCents } of receipts.flatMap(row => row.covers)) paid[payment] = (paid[payment] ?? 0) + commissionCents
  const { lineIds } = s.book.batches.find(row => row.id === last.batchId)
  assert.deepEqual(paid, Object.fromEntries(s.book.lines.filter(line => lineIds.includes(line.id)).map(line => [line.factId, line.cents])))
  assert.deepEqual(owed, [])
})

test('Twelve months, entered as the guide says, pay twelve monthly payments and not a thirteenth', async () => {
  const twelve = Number(descriptions['migration.preview'].match(/(\d+) for twelve months/)[1])
  const s = programme()
  await s.run('programme.publish', { ...plan, id: 'silver', programme: 'agencies', rateBps: 1500, renewalDays: twelve, eligibleCustomers: 'new', qualification: 'paid-sale', payoutSchedule: 'monthly', adjustmentRule: 'carry-forward', promotion: 'Facts only.' })
  await s.run('partner.set_membership', { id: 'castell', name: 'Castell', termsId: 'silver', acceptedAt: '2025-06-20T00:00:00Z', evidence: 'agreement/castell', contacts: [{ email: 'marc@example.com', role: 'sales' }] })
  await s.run('claim.record', { id: 'c', partnerId: 'castell', customer: 'cus', offering: 'payroll', kind: 'introduction', occurredAt: '2026-01-01T00:00:00Z', actor: 'marc@example.com', evidence: 'mail/c' })
  s.now = '2027-03-01T09:00:00Z'
  const facts = Array.from({ length: 13 }, (_, n) => ({ id: 'm' + n, saleId: 'm' + n, kind: 'sale', customer: 'cus', offering: 'payroll', occurredAt: new Date(Date.UTC(2026, n, 20, 16)).toISOString(), cents: 19900, mode: 'live', evidence: 'billing/m' + n }))
  await s.run('source.reconcile', { facts })
  for (const { id: saleId } of facts) await s.run('claim.resolve', { saleId })
  const { lines } = await s.run('commission.reconcile', {})
  assert.deepEqual([lines.length, lines.at(-1).saleId], [12, 'm11'])
})

test('A level the records contradict is named before anything moves', async () => {
  const s = programme(), { rows } = s
  const reasons = async change => (await s.preview({ ...rows, ...change })).issues.map(row => row.reason).join(' ')
  assert.match(await reasons({ partners: [{ ...rows.partners[0], termsId: 'silver' }] }), /level at the cutoff/)
  assert.match(await reasons({ claims: [{ ...rows.claims[0], termsId: 'gold' }, rows.claims[1]] }), /was on silver when this customer was introduced/)
  assert.match(await reasons({ levels: [{ ...rows.levels[0], changedAt: '2027-01-02T00:00:00Z' }] }), /outside the membership or snapshot dates/)
  assert.match(await reasons({ terms: rows.terms.map(row => ({ ...row, effectiveAt: '2026-08-01T00:00:00Z' })), levels: rows.levels }), /before its terms took effect on 2026-08-01/)
  // Without the change the old payments do not add up, and the preview says so.
  const { levels: _, ...unlevelled } = rows
  const flat = await s.preview({ ...unlevelled, claims: rows.claims.map(row => ({ ...row, termsId: 'gold' })) })
  assert.equal(flat.carry.ready, false)
  assert.match(flat.carry.problems.join(' '), /sale p1 earned 5985 cents at the source and 7980 cents under its terms/)
})
