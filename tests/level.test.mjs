// An agency moves up under the agreement it accepted. Its present customers earn the new share from their next payment.
import assert from 'node:assert/strict'
import test from 'node:test'
import { commands } from '../src/rattan/commands.ts'
import { emptyBook } from '../src/rattan/model.ts'
import { invite } from '../src/rattan/view/invite.ts'

const rule = { track: 'agency', offering: 'payroll', effectiveAt: '2026-01-01T00:00:00Z', windowDays: 180, holdDays: 30, renewalDays: 364, bounty: 0, minimum: 500,
  precedence: 'introduction', bountyRefund: 'full', eligibleCustomers: 'new', qualification: 'paid-sale', payoutSchedule: 'monthly', adjustmentRule: 'carry-forward',
  promotion: 'Approved facts only.', disclosure: 'We are paid for introductions.' }

async function agency() {
  const s = { book: emptyBook(), now: '2026-06-15T09:00:00Z' }
  s.run = async (name, data, who = { actor: 'owner@example.test', role: 'owner' }) => {
    const next = structuredClone(s.book)
    const result = await commands[name](next, structuredClone(data), { ...who, now: s.now, origin: 'https://rattan.test' })
    s.book = next
    return result
  }
  s.sale = (id, customer, occurredAt, more) => ({ id, saleId: id, kind: 'sale', customer, offering: 'payroll', occurredAt, cents: 20000, mode: 'live', evidence: 'billing/' + id, ...more })
  s.pay = async (...facts) => {
    await s.run('source.reconcile', { facts })
    for (const fact of facts) if (fact.kind === 'sale') await s.run('claim.resolve', { saleId: fact.id })
    const { issues } = await s.run('commission.reconcile', {})
    assert.deepEqual(issues, [])
  }
  s.earned = saleId => s.book.lines.filter(line => line.saleId === saleId).reduce((sum, line) => sum + line.cents, 0)
  for (const [level, rateBps] of [['registered', 1000], ['silver', 1500], ['gold', 2000]]) await s.run('programme.publish', { ...rule, id: level, programme: 'agencies-' + level, rateBps })
  await s.run('partner.set_membership', { id: 'halden', name: 'Halden', termsId: 'registered', acceptedAt: '2026-01-05T00:00:00Z', evidence: 'agreement/halden',
    contacts: [{ email: 'siri@example.com', role: 'sales' }, { email: 'books@example.com', role: 'finance' }] })
  s.introduce = (id, customer, occurredAt) => s.run('claim.record', { id, partnerId: 'halden', customer, offering: 'payroll', kind: 'introduction', occurredAt, actor: 'siri@example.com', evidence: 'mail/' + id })
  await s.introduce('c1', 'cus_1', '2026-02-01T00:00:00Z')
  await s.pay(s.sale('p1', 'cus_1', '2026-02-10T09:00:00Z'), s.sale('p2', 'cus_1', '2026-06-14T09:00:00Z'))
  s.level = (termsId, changedAt) => s.run('partner.set_membership', { id: 'halden', termsId, changedAt, evidence: 'letter/' + termsId })
  return s
}

test('A partner who moves up earns the new share on present and new customers, and keeps what was earned before', async () => {
  const s = await agency()
  await s.level('silver', '2026-06-15T00:00:00Z')
  await s.level('silver', '2026-06-15T00:00:00Z')
  s.now = '2027-03-01T09:00:00Z'
  // A customer introduced before the change who first pays after it, and one introduced after it.
  await s.introduce('c2', 'cus_2', '2026-06-01T00:00:00Z')
  await s.introduce('c3', 'cus_3', '2026-07-01T00:00:00Z')
  assert.deepEqual(s.book.claims.map(claim => claim.termsId), ['registered', 'registered', 'silver'])
  await s.pay(s.sale('p3', 'cus_1', '2026-07-14T09:00:00Z'), s.sale('p4', 'cus_2', '2026-08-01T00:00:00Z'), s.sale('p5', 'cus_3', '2026-08-02T00:00:00Z'),
    s.sale('late', 'cus_1', '2027-02-10T09:00:00Z'))
  // The customer's own first payment still ends the twelve months.
  assert.deepEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'late'].map(s.earned), [2000, 2000, 3000, 3000, 3000, 0])
  // A refund takes back the share that payment earned, not the present one.
  await s.pay(s.sale('r2', 'cus_1', '2026-07-20T09:00:00Z', { saleId: 'p2', kind: 'refund', cents: 10000 }), s.sale('r3', 'cus_1', '2026-07-20T09:00:00Z', { saleId: 'p3', kind: 'refund', cents: 10000 }))
  assert.deepEqual(['p2', 'p3'].map(s.earned), [1000, 1500])
  const report = await s.run('report.run', { mode: 'live' })
  assert.deepEqual([...new Set(report.exceptions.map(row => row.recordId))], ['late'])
  assert.equal(report.totals.netCommissionCents, 2000 + 1000 + 1500 + 3000 + 3000)
  assert.equal((await s.run('payout.prepare', { id: 'run', partnerId: 'halden', mode: 'live', cutoff: '2027-02-28T00:00:00Z' })).cents, 10500)
})

test('A change of level recorded late corrects only the payments made since, and the report still proves every one', async () => {
  const s = await agency()
  await s.introduce('c2', 'cus_2', '2026-06-01T00:00:00Z')
  s.now = '2026-08-20T09:00:00Z'
  // Introduced after the change and recorded before anyone entered it.
  for (const customer of ['3', '4']) await s.introduce('c' + customer, 'cus_' + customer, '2026-07-05T00:00:00Z')
  await s.pay(s.sale('p3', 'cus_1', '2026-07-14T09:00:00Z'), s.sale('p4', 'cus_3', '2026-07-10T09:00:00Z'))
  await s.run('payout.prepare', { id: 'july', partnerId: 'halden', mode: 'live', cutoff: '2026-08-19T00:00:00Z' })
  await s.run('payout.record_receipts', { id: 'bank', batchId: 'july', status: 'settled', cents: 8000, evidence: 'bank/1', occurredAt: s.now })
  s.now = '2026-08-21T09:00:00Z'
  await s.level('silver', '2026-07-01T00:00:00Z')
  await s.introduce('c3', 'cus_3', '2026-07-05T00:00:00Z')
  await s.pay(s.sale('p5', 'cus_4', '2026-08-21T08:00:00Z'))
  assert.equal((await s.run('claim.resolve', { saleId: 'p4' })).claimId, 'c3')
  assert.deepEqual(['p1', 'p2', 'p3', 'p4', 'p5'].map(s.earned), [2000, 2000, 3000, 3000, 3000])
  assert.deepEqual((await s.run('report.run', { mode: 'live' })).exceptions, [])
  // The partner is owed the difference once, and its own view shows both shares.
  assert.equal((await s.run('payout.prepare', { id: 'difference', partnerId: 'halden', mode: 'live', cutoff: '2026-08-20T00:00:00Z' })).cents, 2000)
  const view = await s.run('portal.read_partner_view', { partnerId: 'halden', role: 'finance' }, { actor: 'books@example.com', role: 'finance', partnerId: 'halden' })
  assert.equal(view.membership.acceptedAt, '2026-01-05T00:00:00Z')
  assert.equal(view.terms.id, 'silver')
})

test('A change of level leaves customers of another agreement on that agreement', async () => {
  const s = await agency(), other = { fixed: { rateBps: 0, bounty: 5000, renewalDays: 0 }, tax: { offering: 'tax', rateBps: 1000 } }
  for (const [id, terms] of Object.entries(other)) {
    const offering = terms.offering ?? 'payroll'
    await s.run('programme.publish', { ...rule, id, programme: 'agencies-' + id, ...terms })
    await s.run('partner.set_membership', { id, name: id, termsId: id, acceptedAt: '2026-01-05T00:00:00Z', evidence: 'agreement/' + id, contacts: [{ email: id + '@example.com', role: 'sales' }] })
    await s.run('claim.record', { id: 'claim-' + id, partnerId: id, customer: 'cus_' + id, offering, kind: 'introduction', occurredAt: '2026-06-01T00:00:00Z', actor: id + '@example.com', evidence: 'mail/' + id })
    await s.run('partner.invite', { id: 'offer-' + id, partnerId: id, name: id, email: id + '@example.com', role: 'sales', termsId: 'registered', expiresAt: '2026-07-01T00:00:00Z' })
    await s.run('partner.record_acceptance', { inviteId: 'offer-' + id, termsId: 'registered', evidence: 'session/' + id }, { actor: id + '@example.com', role: 'sales' })
  }
  s.now = '2026-07-10T09:00:00Z'
  for (const id of ['fixed', 'tax']) await s.run('partner.set_membership', { id, termsId: 'silver', changedAt: '2026-07-01T00:00:00Z', evidence: 'letter/' + id })
  await s.pay(s.sale('fixed', 'cus_fixed', '2026-07-05T00:00:00Z'), s.sale('tax', 'cus_tax', '2026-07-05T00:00:00Z', { offering: 'tax' }))
  assert.deepEqual(['fixed', 'tax'].map(s.earned), [5000, 2000])
})

test('A link shared before the change goes on earning, at the level its partner has when it is used', async () => {
  const s = await agency()
  for (const [id, rateBps] of [['basic', 1000], ['plus', 2000]]) {
    await s.run('programme.publish', { ...rule, id, programme: 'links-' + id, track: 'affiliate', precedence: 'first', rateBps })
  }
  await s.run('partner.set_membership', { id: 'ada', name: 'Ada', termsId: 'basic', acceptedAt: '2026-01-05T00:00:00Z', evidence: 'agreement/ada', contacts: [{ email: 'ada@example.com', role: 'finance' }] })
  await s.run('tracking.observe', { kind: 'destination', url: 'https://company.example/', evidence: 'site/home' })
  const link = await s.run('tracking.issue', { partnerId: 'ada', url: 'https://company.example/', expiresAt: '2027-06-01T00:00:00Z', requestId: 'ada-1' })
  s.now = '2026-07-20T09:00:00Z'
  await s.run('partner.set_membership', { id: 'ada', termsId: 'plus', changedAt: '2026-07-01T00:00:00Z', evidence: 'letter/plus' })
  for (const [id, on] of [['before', '2026-06-20T10:00:00Z'], ['after', '2026-07-10T10:00:00Z']]) {
    await s.run('source.reconcile', { facts: [s.sale(id, 'cus_' + id, on)] })
    await s.run('tracking.observe', { kind: 'checkout', id: 'cs_' + id, saleId: id, linkId: link.id, linkSource: 'checkout', occurredAt: on, evidence: 'billing/cs_' + id })
    assert.equal((await s.run('tracking.inspect', { saleId: id })).status, 'attributed')
    await s.run('claim.resolve', { saleId: id })
  }
  await s.run('commission.reconcile', {})
  assert.deepEqual(['before', 'after'].map(s.earned), [2000, 4000])
})

test('Partners who accept new terms keep their links and codes, and only new customers earn the new share', async () => {
  const s = await agency()
  const links = { ...rule, programme: 'links', track: 'affiliate', precedence: 'code' }
  await s.run('programme.publish', { ...links, id: 'share-25', rateBps: 2500 })
  await s.run('partner.set_membership', { id: 'ada', name: 'Ada', termsId: 'share-25', acceptedAt: '2026-01-05T00:00:00Z', evidence: 'agreement/ada', contacts: [{ email: 'ada@example.com', role: 'finance' }] })
  await s.run('tracking.observe', { kind: 'destination', url: 'https://company.example/', evidence: 'site/home' })
  await s.run('tracking.observe', { kind: 'code', code: 'ADA15', evidence: 'billing/ADA15' })
  const link = await s.run('tracking.issue', { partnerId: 'ada', url: 'https://company.example/', expiresAt: '2027-06-01T00:00:00Z', requestId: 'ada-1' })
  await s.run('tracking.map_code', { id: link.id, code: 'ADA15' })
  const buy = async (id, customer, occurredAt, by) => {
    await s.run('source.reconcile', { facts: [s.sale(id, customer, occurredAt)] })
    if (by) {
      await s.run('tracking.observe', { kind: 'checkout', id: 'cs_' + id, saleId: id, occurredAt, evidence: 'billing/cs_' + id, ...by })
      assert.equal((await s.run('tracking.inspect', { saleId: id })).status, 'attributed')
    }
    await s.run('claim.resolve', { saleId: id })
    assert.deepEqual((await s.run('commission.reconcile', {})).issues, [])
  }
  const click = clickedAt => ({ linkId: link.id, linkSource: 'click', consent: true, clickedAt })
  s.now = '2026-06-16T09:00:00Z'
  await buy('old', 'cus_old', '2026-06-16T08:00:00Z', { code: 'ADA15' })
  // Agreed ten days before it takes effect.
  s.now = '2026-06-20T09:00:00Z'
  await s.run('programme.publish', { ...links, id: 'share-20', rateBps: 2000, effectiveAt: '2026-07-01T00:00:00Z' })
  await s.run('partner.invite', { id: 'offer', partnerId: 'ada', name: 'Ada', email: 'ada@example.com', role: 'finance', termsId: 'share-20', expiresAt: '2026-07-20T00:00:00Z' })
  const ada = { actor: 'ada@example.com', role: 'finance', partnerId: 'ada' }, opened = async () => invite(await s.run('partner.read', { inviteId: 'offer' }, ada), 'revision')
  assert.match(await opened(), /Customers you already brought<\/span><strong>They keep your present terms\. This version counts for customers you bring after you accept it<.*You earn<\/span><strong>20%/s)
  await s.run('partner.record_acceptance', { inviteId: 'offer', termsId: 'share-20', evidence: 'assent/ada' }, ada)
  assert.doesNotMatch(await opened(), /already brought/)
  s.now = '2026-08-20T09:00:00Z'
  await buy('early', 'cus_early', '2026-06-25T10:00:00Z', { code: 'ADA15' })
  await buy('clicked', 'cus_clicked', '2026-07-05T10:00:00Z', click('2026-06-18T10:00:00Z'))
  await buy('code', 'cus_code', '2026-07-10T10:00:00Z', { code: 'ADA15' })
  await buy('link', 'cus_link', '2026-07-12T10:00:00Z', click('2026-07-11T10:00:00Z'))
  await buy('renewed', 'cus_old', '2026-07-16T08:00:00Z')
  assert.deepEqual(['old', 'early', 'clicked', 'code', 'link', 'renewed'].map(s.earned), [5000, 5000, 5000, 4000, 4000, 5000])
  assert.deepEqual((await s.run('report.run', { mode: 'live' })).exceptions, [])

  // An earlier version recorded this claim under the replaced terms, where it could not earn. A new look puts it right once.
  await s.run('source.reconcile', { facts: [s.sale('stuck', 'cus_stuck', '2026-08-01T10:00:00Z')] })
  await s.run('tracking.observe', { kind: 'checkout', id: 'cs_stuck', saleId: 'stuck', occurredAt: '2026-08-01T10:00:00Z', evidence: 'billing/cs_stuck', code: 'ADA15' })
  const { claimId } = await s.run('tracking.inspect', { saleId: 'stuck' })
  s.book.claims.find(claim => claim.id === claimId).termsId = 'share-25'
  assert.equal((await s.run('claim.resolve', { saleId: 'stuck' })).claimId, null)
  const again = await s.run('tracking.inspect', { saleId: 'stuck' })
  assert.deepEqual(await s.run('tracking.inspect', { saleId: 'stuck' }), again)
  assert.equal((await s.run('claim.resolve', { saleId: 'stuck' })).claimId, again.claimId)
  await s.run('commission.reconcile', {})
  assert.equal(s.earned('stuck'), 4000)

  // Terms for another product stand beside these, so the same link goes on earning the same share.
  await s.run('programme.publish', { ...links, id: 'tax', programme: 'tax', offering: 'tax', rateBps: 1000 })
  await s.run('partner.invite', { id: 'offer-tax', partnerId: 'ada', name: 'Ada', email: 'ada@example.com', role: 'finance', termsId: 'tax', expiresAt: '2026-09-20T00:00:00Z' })
  await s.run('partner.record_acceptance', { inviteId: 'offer-tax', termsId: 'tax', evidence: 'assent/tax' }, ada)
  s.now = '2026-09-10T09:00:00Z'
  await buy('beside', 'cus_beside', '2026-09-01T10:00:00Z', { code: 'ADA15' })
  assert.equal(s.earned('beside'), 4000)
})

test('A change of level needs its evidence and order, and an offer of the old terms cannot undo it', async () => {
  const s = await agency()
  await s.run('partner.invite', { id: 'old-offer', partnerId: 'halden', name: 'Halden', email: 'new@example.com', role: 'finance', termsId: 'registered', expiresAt: '2026-07-15T00:00:00Z' })
  s.now = '2026-06-16T09:00:00Z'
  await assert.rejects(s.run('partner.set_membership', { id: 'halden', termsId: 'silver', changedAt: '2026-06-15T00:00:00Z' }), /evidence/)
  await assert.rejects(s.level('silver', '2026-07-01T00:00:00Z'), /future/)
  await s.level('silver', '2026-06-15T00:00:00Z')
  await assert.rejects(s.level('gold', '2026-06-01T00:00:00Z'), /after the last change/)
  await assert.rejects(s.run('partner.record_acceptance', { inviteId: 'old-offer', termsId: 'registered', evidence: 'session/1' }, { actor: 'new@example.com', role: 'finance' }), /no longer open/)
  assert.equal(s.book.partners[0].termsId, 'silver')
})
