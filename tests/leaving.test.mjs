// A partner leaves. The company chooses once what its customers' later payments earn it, and nothing it was already owed is lost.
// RATTAN_BUILT_WORKER=1 runs the emitted Worker.
import assert from 'node:assert/strict'
import test from 'node:test'
import { asking, failure, terms } from './owner-request.mjs'
import { savedBook } from './saved.mjs'

const on = day => new Date(Date.UTC(2026, 1, day)).toISOString()
const pay = (id, day, more) => ({ id, saleId: id, kind: 'sale', mode: 'live', customer: 'Alder & Voss', offering: 'Annual', cents: 100000, occurredAt: on(day), evidence: 'bank/' + id, ...more })
const end = { id: 'north', endedAt: on(10), evidence: 'letter/north' }

test('later payments of a partner who left earn nothing when the owner chooses so, and what was posted stays owed', async t => {
  const { s, agreed } = await asking(t)
  await agreed('programme.publish', { ...terms, bountyRefund: 'prorate' })
  await agreed('partner.set_membership', { id: 'north', name: 'North Agency', termsId: terms.id, acceptedAt: '2026-01-05T00:00:00Z', evidence: 'agreement/north',
    contacts: [{ email: 'sales@north.example', role: 'sales' }] })
  await agreed('claim.record', { id: 'intro', partnerId: 'north', actor: 'sales@north.example', customer: 'Alder & Voss', offering: 'Annual', kind: 'introduction', occurredAt: '2026-01-20T00:00:00Z', evidence: 'crm/1' })
  const credit = {}
  const post = async (...facts) => {
    await agreed('source.reconcile', { facts })
    for (const { id, kind } of facts) if (kind === 'sale') credit[id] = (await agreed('claim.resolve', { saleId: id })).shown.text
    return (await agreed('commission.reconcile', {})).result
  }
  const totals = async () => {
    const { facts, lines } = await savedBook(s.env.DB)
    return Object.fromEntries(facts.filter(fact => fact.kind === 'sale').map(({ id }) =>
      [id, lines.filter(line => line.saleId === id).reduce((cents, line) => cents + line.cents, 0)]))
  }
  await post(pay('before', 1), pay('posted', 12))

  // Without the choice a partner who left goes on earning, as in every version before.
  const { shown: usual } = await agreed('partner.set_membership', end)
  assert.equal(usual.subject, 'North Agency, membership ends')
  assert.ok(usual.lines.includes('New customers no longer earn for it. Customers it brought who first paid before that day go on earning for it under its terms.'))
  await post(pay('usual', 13))
  assert.deepEqual(await totals(), { before: 10000, posted: 10000, usual: 10000 })

  // The owner can still choose for a partner who left long ago, and reads what stays owed.
  const { shown } = await agreed('partner.set_membership', { ...end, evidence: 'agreement/clause-9', laterPayments: 'none' })
  assert.equal(shown.subject, 'North Agency, what it earns after leaving')
  assert.deepEqual(shown.lines.slice(1, 5), ['Ended on Feb 10, 2026', 'Later payments earn it nothing: every payment from that day on, also from customers it brought and whatever its terms say.',
    'Check first that your agreement with this partner allows that.', 'Already posted for payments since that day, and not taken back: USD 200.00'])
  const { issues } = await post(pay('later', 14), pay('late record', 9), { ...pay('back', 15), saleId: 'posted', kind: 'refund', cents: 50000 })
  assert.deepEqual(issues, [])
  // The owner is not asked to credit a partner who left without reading that it earns nothing on that payment.
  for (const [id, nothing] of [['usual', false], ['later', true], ['late record', false]]) assert.equal(/credit to North Agency, who had left by then and earns nothing on it/.test(credit[id]), nothing, credit[id])
  // Payments that can no longer earn, and a dispute answer that fits nothing, are no open question about who earns.
  await agreed('claim.record', { id: 'late intro', partnerId: 'north', actor: 'sales@north.example', customer: 'Birch', offering: 'Annual', kind: 'introduction', occurredAt: '2026-01-21T00:00:00Z', evidence: 'crm/2' })
  await agreed('source.reconcile', { facts: [pay('unpaid before', 12, { customer: 'Birch' }), pay('unresolved', 16)] })
  // A payment from before that day still earns, however late it is recorded, and a refund still takes back its share.
  assert.deepEqual(await totals(), { before: 10000, posted: 5000, usual: 10000, later: 0, 'late record': 10000, 'unpaid before': 0, unresolved: 0 })
  const page = await (await s.request(new Request('https://rattan.test/app/reports?mode=live', { headers: { cookie: s.cookie } }))).text()
  assert.match(page, /<span>Paid after its partner left<\/span><b>\$0\.00/)
  const last = (await agreed('payout.prepare', { id: 'last', partnerId: 'north', mode: 'live', cutoff: on(28) })).result
  assert.deepEqual([last.cents, last.undecided], [35000, undefined])

  // A choice can be taken back. Asked again it changes nothing.
  await agreed('partner.set_membership', { ...end, laterPayments: 'earn' })
  await agreed('commission.reconcile', {})
  assert.equal((await totals()).later, 10000)
  const ends = async () => (await savedBook(s.env.DB)).extra.membership.filter(row => row.kind === 'end').length, before = await ends()
  await agreed('partner.set_membership', { ...end, laterPayments: 'earn' })
  assert.equal(await ends(), before)
})

test('a refund that is not counted holds the last payment to a partner who left, by hand too, and only that partner’s', async t => {
  const lab = await asking(t), { s, agreed } = lab
  await agreed('programme.publish', { ...terms, bountyRefund: 'prorate' })
  for (const [id, day] of [['north', '20'], ['south', '25']]) {
    await agreed('partner.set_membership', { id, name: id + ' agency', termsId: terms.id, acceptedAt: '2026-01-05T00:00:00Z', evidence: 'agreement/' + id, contacts: [{ email: `sales@${id}.example`, role: 'sales' }] })
    await agreed('claim.record', { id: 'intro-' + id, partnerId: id, actor: `sales@${id}.example`, customer: 'Alder & Voss', offering: 'Annual', kind: 'introduction', occurredAt: `2026-01-${day}T00:00:00Z`, evidence: 'crm/' + id })
  }
  await agreed('source.reconcile', { facts: [pay('one', 1)] })
  await agreed('claim.resolve', { saleId: 'one' })
  await agreed('commission.reconcile', {})
  await agreed('partner.set_membership', { ...end, laterPayments: 'none' })
  await agreed('source.reconcile', { facts: [pay('back', 11, { saleId: 'one', kind: 'refund', cents: 40000, customer: 'Alder and Voss' })] })
  const last = (id, how) => ({ id, partnerId: 'north', mode: 'live', ...how }), paid = { cents: 6000, evidence: 'bank/last', occurredAt: on(12) }
  for (const how of [{ cutoff: on(28) }, { paid }]) {
    const held = await s.tool('payout.prepare', { data: last('held', how), revision: lab.revision, idempotency_key: crypto.randomUUID() })
    assert.match(failure(held).reason, /Sale one: The recorded refund back does not fit this sale.*Send data\.corrections to source\.reconcile/)
  }
  // Who earns the sale is settled, so the other partner's statement does not call it open.
  const other = (await agreed('payout.prepare', { ...last('other', { cutoff: on(28) }), partnerId: 'south' })).result
  assert.deepEqual([other.cents, other.undecided], [0, undefined])
  await agreed('source.reconcile', { corrections: [{ id: 'back', cents: 0, reason: 'Customer written another way', evidence: 'note' }], facts: [pay('back-2', 11, { saleId: 'one', kind: 'refund', cents: 40000 })] })
  await agreed('commission.reconcile', {})
  assert.equal((await agreed('payout.prepare', last('last', { paid }))).result.cents, 6000)
})
