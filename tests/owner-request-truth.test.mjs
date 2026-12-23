// What the owner reads is what a yes does. A call that cannot run reaches nobody.
import assert from 'node:assert/strict'
import test from 'node:test'
import { autonomousPolicy } from './agent-signing.mjs'
import { asking, askOwner, failure, recorded, sales, terms } from './owner-request.mjs'
import { member } from './recipient.mjs'
import { savedBook } from './saved.mjs'

const more = { kind: 'sale', mode: 'live', customer: 'Alder & Voss', offering: 'Annual', occurredAt: '2026-06-01T00:00:00.000Z' }
const evidence = 'agreement/change'

test('the sums and warnings in a request are those of its outcome', async t => {
  const lab = await asking(t), { agreed } = lab
  await recorded(lab)
  // One payment sent twice and one already on record add one payment.
  const twice = { ...more, id: 'x1', saleId: 'x1', cents: 10000, evidence: 'bank/x1' }
  const billing = await agreed('source.reconcile', { facts: [twice, twice, sales[0]] })
  assert.equal(billing.result.added, 1)
  assert.deepEqual(billing.shown.lines.slice(1, 3), ['1 sale, USD 100.00 in all', 'Already recorded and not counted again: 1'])
  assert.match(billing.shown.text, /^Sale x1: USD 100\.00.*\nSale pay-1: .*, already recorded$/)

  // A checkout without a time of day cannot be matched. Its sale is named and stays out of the sum.
  for (const [saleId, occurredAt] of [['pay-1', '2026-02-03'], ['pay-2', '2026-02-03T00:00:00Z']])
    await agreed('tracking.observe', { kind: 'checkout', id: 'checkout-' + saleId, saleId, code: 'SPRING', occurredAt, evidence: 'shop/' + saleId })
  const { shown: matched, result } = await agreed('tracking.inspect', { saleIds: ['pay-1', 'pay-2'] })
  assert.deepEqual(result.refused.map(row => row.saleId), ['pay-1'])
  assert.deepEqual(matched.lines.slice(1, 3), ['1 sale, USD 2.00 in all', 'Left out, with the reason below: 1 sale'])

  // Two sales are posted although something about them is open. The owner reads that first, and nothing is said to be left out.
  await agreed('source.reconcile', { facts: [{ ...more, id: 'won-1', saleId: 'pay-1', kind: 'won', cents: 50, evidence: 'bank/won' }] })
  await agreed('claim.resolve', { saleIds: ['pay-1', 'pay-2'] })
  await agreed('claim.record', { id: 'declined', claimId: 'intro-south', status: 'declined', exclusion: 'self_referral', since: '2026-01-10T00:00:00Z', occurredAt: '2026-06-05T00:00:00Z', evidence: 'crm/declined' })
  const post = await agreed('commission.reconcile', {})
  const posted = post.result.lines.map(line => line.saleId)
  assert.ok(posted.includes('pay-1') && posted.includes('pay-2'))
  assert.ok(post.shown.lines.includes('Posted although something is open: 2 sales'), post.shown.lines.join('\n'))
  for (const { saleId, reason } of post.result.issues)
    assert.ok(post.shown.text.includes(`${posted.includes(saleId) ? 'Check first' : 'Left out'}: sale ${saleId}. ${reason}`), saleId)

  // A new name or a new person in charge is shown, and nobody's access is said to change.
  const about = data => agreed('partner.set_membership', { id: 'north', evidence, ...data })
  const same = 'Change the details of this partner. Who has access stays the same.'
  assert.deepEqual((await about({ name: 'North & Sons' })).shown.lines.slice(0, 2), [same, 'New name: North & Sons'])
  const owner = (await about({ ownerEmail: 'boss@example.test' })).shown.lines
  assert.equal(owner[0], same)
  assert.match(owner[1], /^Looked after by boss@example\.test, until now by /)

  // A partner who leaves keeps earning on customers it brought. The owner reads that before the yes.
  assert.ok((await about({ endedAt: '2026-06-06T00:00:00Z' })).shown.lines.includes(
    'New customers no longer earn for it. Customers it brought who first paid before that day go on earning for it under its terms.'))
})

test('a customer written another way than in the introduction is named before a partner goes unpaid', async t => {
  const { agreed, s } = await asking(t)
  await agreed('programme.publish', terms)
  await agreed('partner.set_membership', { id: 'north', name: 'North Agency', termsId: terms.id, acceptedAt: '2026-05-01T00:00:00Z', evidence: 'agreement/north',
    contacts: [{ email: 'sales@north.example', role: 'sales' }] })
  await agreed('claim.record', { id: 'intro', partnerId: 'north', actor: 'sales@north.example', customer: 'Alder & Voss Ltd', offering: 'Annual',
    kind: 'introduction', occurredAt: '2026-05-20T00:00:00Z', evidence: 'crm/intro' })
  const pay = (id, customer) => ({ ...more, id, saleId: id, customer, cents: 100000, evidence: 'bank/' + id })
  const { result } = await agreed('source.reconcile', { facts: [pay('same', 'ALDER  VOSS LTD.'), pay('other', 'Alder Vossen')] })
  assert.deepEqual(result.notices.map(row => [row.factId, row.code]), [['same', 'claim_written_differently']])
  const { shown, result: credit } = await agreed('claim.resolve', { saleIds: ['same', 'other'] })
  assert.match(shown.text, /ALDER {1,2}VOSS LTD\..*credit to nobody\. Look first: North Agency has a claim for Alder & Voss Ltd, Annual/)
  assert.deepEqual(credit.sales.map(row => [row.claimId, row.nearClaims?.map(near => near.claimId)]), [[null, ['intro']], [null, undefined]])

  // Nothing is guessed. Recorded as the introduction writes it, the sale earns.
  await agreed('source.reconcile', { corrections: [{ id: 'same', cents: 0, reason: 'Customer written another way', evidence: 'bank/same' }], facts: [{ ...pay('same-2', 'Alder & Voss Ltd'), evidence: 'bank/same' }] })
  const again = await agreed('claim.resolve', { saleId: 'same-2' })
  assert.deepEqual([again.result.claimId, again.result.nearClaims], ['intro', undefined])
  assert.ok((await savedBook(s.env.DB)).decisions.every(row => !('nearClaims' in row)))
})

test('the owner reads who else claims a sale before it is credited and before it is paid', async t => {
  const lab = await asking(t), { agreed } = lab
  await recorded(lab)
  await agreed('claim.record', { id: 'late-south', partnerId: 'south', actor: 'sales@south.example', customer: 'Alder & Voss', offering: 'Annual',
    kind: 'introduction', occurredAt: '2026-01-25T00:00:00Z', evidence: 'crm/late' })
  await agreed('claim.resolve', { saleIds: ['pay-1', 'pay-2'] })
  // The customer's 50 payments are one line, not fifty. Every one of them inherits the credit of the first.
  const look = 'Look first: South Studio also claimed 50 sales in here'
  const why = 'Also claimed: South Studio, introduction on Jan 25, 2026, for Alder & Voss, sale pay-1, pay-3, pay-5, pay-7, pay-9 and 45 more. ' +
    'Credited to North Agency. An earlier eligible claim ranks ahead under these terms.\n'
  const payout = id => ({ id, partnerId: id, mode: 'live', cutoff: '2026-06-30T00:00:00Z' })
  for (const [name, data] of [['commission.reconcile', {}], ['payout.prepare', payout('north')]]) {
    const { shown, result } = await agreed(name, data)
    assert.ok(shown.lines.includes(look), name)
    assert.ok(shown.text.startsWith(why), name)
    assert.deepEqual(result.alsoClaimed.map(row => [row.saleIds.length, row.alsoClaimedBy.map(rival => rival.partnerName)]), [[50, ['South Studio']]], name)
  }
  // Nobody else claims the customer of the other partner.
  const alone = await agreed('payout.prepare', payout('south'))
  assert.equal(alone.result.alsoClaimed, undefined)
  assert.doesNotMatch(alone.shown.lines.join('\n') + alone.shown.text, /also claimed/i)

  // A partner reads nothing of it: neither who else claims a sale, nor how that one wrote the customer.
  const { s } = lab
  await agreed('claim.record', { id: 'near-south', partnerId: 'south', actor: 'sales@south.example', customer: 'Alder Voss Holding', offering: 'Annual', kind: 'introduction', occurredAt: '2026-01-26T00:00:00Z', evidence: 'crm/near' })
  await agreed('partner.set_membership', { id: 'north', contacts: [{ email: 'north@example.test', role: 'finance' }], evidence: 'agreement/contacts' })
  await s.adopt(autonomousPolicy())
  const { cookie, token } = await member(s, 'north')
  const page = await (await s.request(new Request('https://rattan.test/app', { headers: { cookie } }))).text()
  assert.match(page, /This page names no customers\. To ask which customer an entry belongs to, /)
  const own = await Promise.all([['partner.read', { partnerId: 'north' }], ['claim.explain', { partnerId: 'north', saleId: 'pay-1' }], ['report.run', { mode: 'live', partnerId: 'north' }]]
    .map(async ([name, data]) => {
      const reply = await s.tool(name, { data }, token)
      assert.ok(reply.structuredContent, name + JSON.stringify(failure(reply)))
      return JSON.stringify(reply.structuredContent)
    }))
  for (const text of [page, ...own]) assert.doesNotMatch(text, /south|Alder Voss Holding/i)
})

test('a payout names the payments it leaves out because nobody settled who earns them', async t => {
  const { agreed } = await asking(t)
  await agreed('programme.publish', terms)
  await agreed('partner.set_membership', { id: 'north', name: 'North Agency', termsId: terms.id, acceptedAt: '2026-01-05T00:00:00Z', evidence, contacts: [{ email: 'sales@north.example', role: 'sales' }] })
  await agreed('claim.record', { id: 'intro', partnerId: 'north', actor: 'sales@north.example', customer: 'Alder & Voss', offering: 'Annual', kind: 'introduction', occurredAt: '2026-05-20T00:00:00Z', evidence: 'crm/1' })
  await agreed('source.reconcile', { facts: [{ ...more, id: 'x1', saleId: 'x1', cents: 40000, evidence: 'bank/x1' }, { ...more, id: 'x2', saleId: 'x2', customer: 'Birch', cents: 7000, evidence: 'bank/x2' }] })
  const payout = id => agreed('payout.prepare', { id, partnerId: 'north', mode: 'live', cutoff: '2026-06-30T00:00:00Z' })
  const { shown, result } = await payout('early')
  assert.deepEqual([result.cents, result.undecided.map(row => row.saleId)], [0, ['x1']])
  assert.ok(shown.lines.includes('Look first: 1 payment may belong to this partner and is not in this sum, because the credit is not settled'))
  assert.match(shown.text, /^Credit not settled: sale x1 from Alder & Voss, USD 400\.00, Jun 1, 2026\. /)
  await agreed('claim.resolve', { saleId: 'x1' })
  await agreed('commission.reconcile', {})
  const { result: whole } = await payout('right')
  assert.deepEqual([whole.cents, whole.undecided], [4000, undefined])
})

test('a payment made by hand to a partner who left closes the balance, and the owner reads that it already went out', async t => {
  const lab = await asking(t), { agreed } = lab, day = new Date(Date.now() - 5 * 86_400_000).toISOString()
  await agreed('programme.publish', { ...terms, minimum: 5000, holdDays: 30 })
  await agreed('partner.set_membership', { id: 'stella', name: 'Stella', termsId: terms.id, acceptedAt: '2026-01-05T00:00:00Z', evidence, contacts: [{ email: 'stella@example.test', role: 'sales' }] })
  await agreed('claim.record', { id: 'intro', partnerId: 'stella', actor: 'stella@example.test', customer: 'Alder & Voss', offering: 'Annual', kind: 'introduction', occurredAt: day, evidence: 'crm/1' })
  await agreed('source.reconcile', { facts: [{ ...more, occurredAt: day, id: 'x1', saleId: 'x1', cents: 40000, evidence: 'bank/x1' }] })
  await agreed('claim.resolve', { saleId: 'x1' })
  await agreed('commission.reconcile', {})
  const paid = { cents: 4000, evidence: 'bank/77', occurredAt: new Date(Date.now() - 86_400_000).toISOString() }
  const { shown } = await agreed('payout.prepare', { id: 'last', partnerId: 'stella', mode: 'live', paid })
  assert.equal(shown.lines[0], 'Record a payment that already went out. No funds move.')
  assert.match(shown.lines[1], /^Paid: USD 40\.00 on .*, reference bank\/77$/)
  assert.equal(shown.lines[2], 'Owed here: USD 40.00 for 1 commission, also what was still in its waiting time or under the smallest payout')
  const { result: { balances, exceptions } } = await agreed('report.run', undefined, { data: { mode: 'live' } })
  assert.deepEqual([balances.settledCents, balances.pendingCents, exceptions], [4000, 0, []])
})

test('the owner reads long terms to the end', async t => {
  const lab = await asking(t), last = 'You must also pay us a USD 500 listing fee.'
  const { lines, text } = (await lab.agreed('programme.publish', { ...terms, disclosure: 'We may earn a commission. '.repeat(50) + last })).shown
  assert.ok(text.endsWith(last))
  assert.ok(lines.includes('How they may promote it: Use approved materials.'))
})

test('a call that cannot run or cannot be kept is refused before anybody is asked', async t => {
  const lab = await asking(t), { s } = lab
  await lab.agreed('programme.publish', terms)
  await lab.agreed('partner.set_membership', { id: 'stella', name: 'Stella', termsId: terms.id, acceptedAt: '2026-01-05T00:00:00Z', evidence, contacts: [{ email: 'stella@example.test', role: 'sales' }] })
  const asked = () => s.env.DB.prepare('SELECT COUNT(*) AS n FROM agent_door_approvals').first('n'), before = await asked()
  const refused = async (name, data) => failure(await s.tool(name, { data, revision: lab.revision, idempotency_key: crypto.randomUUID() }))
  for (const [name, data, reason] of [
    ['programme.publish', { ...terms, id: 'half', offering: '' }, /offering/],
    ['partner.set_membership', { id: 'nobody', contacts: [], evidence }, /Unknown membership/],
    ['source.reconcile', { facts: [{ ...more, id: 'x1', saleId: 'x1', cents: 10.5, evidence: 'bank/x1' }] }, /whole number of cents/],
  ]) {
    const refusal = await refused(name, data)
    assert.equal(refusal.code, 'invalid_arguments', name)
    assert.match(refusal.reason, reason)
  }
  const long = { kind: 'disclosure', id: 'long', version: '1', title: 'Long', source: 'Legal', text: 'Plain words. '.repeat(90_000) }
  assert.equal((await refused('portal.publish_material', long)).code, 'held_call_too_large')

  // A partner's own call with an outdated revision reaches nobody either.
  const { token } = await member(s, 'stella'), policy = askOwner()
  policy.rules[0].approver = ['role:owner']
  await s.adopt(policy)
  const late = await s.tool('claim.record', { revision: '0'.repeat(64), idempotency_key: 'late', data: { id: 'c1', partnerId: 'stella', actor: 'stella@example.test',
    customer: 'Birch', offering: 'Annual', kind: 'introduction', occurredAt: '2026-02-01T00:00:00Z', evidence: 'crm/1' } }, { ...token, scope: 'rattan:claim:manage' })
  assert.equal(failure(late).code, 'revision_conflict')
  assert.equal(await asked(), before)
  assert.equal((await savedBook(s.env.DB)).claims.length, 0)
})
