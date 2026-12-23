import assert from 'node:assert/strict'
import test from 'node:test'
import { commands as billing } from '../src/rattan/billing/index.ts'
import { commands } from '../src/rattan/claims/index.ts'
import { decide } from '../src/rattan/decision/index.ts'
import { milestones } from '../src/rattan/view/timeline.ts'
import { emptyBook } from '../src/rattan/model.ts'

const owner = { actor: 'owner@vendor.test', role: 'owner', now: '2026-02-12T10:00:00Z', origin: 'https://vendor.test' }
const sales = { ...owner, actor: 'rep@agency.test', role: 'sales', partnerId: '__proto__' }
const submission = {
  id: 'reg : / 1', partnerId: sales.partnerId, actor: sales.actor,
  customer: 'Example Co', offering: 'Pro', kind: 'registration',
  occurredAt: '2026-02-10T10:00:00Z', evidence: 'submission/21',
}

function bookWithMembership() {
  const book = emptyBook()
  book.terms.push({
    id: 'agency-terms', programme: 'Main', track: 'agency', offering: 'Pro',
    effectiveAt: '2026-01-01T00:00:00Z', windowDays: 30, holdDays: 7, renewalDays: 180,
    rateBps: 2000, bounty: 0, minimum: 1000, disclosure: 'Agency may earn a referral fee.',
    precedence: 'first', bountyRefund: 'full',
  })
  book.partners.push({
    id: sales.partnerId, name: 'Agency', termsId: 'agency-terms', acceptedAt: '2026-01-03T00:00:00Z',
    evidence: 'acceptance/4', contacts: [{ email: sales.actor, role: 'sales' }],
  }, {
    id: 'other-agency', name: 'Other Agency', termsId: 'agency-terms', acceptedAt: '2026-01-03T00:00:00Z',
    evidence: 'acceptance/5', contacts: [{ email: 'rep@other.test', role: 'sales' }],
  })
  return book
}

const draft = commands['claim.draft']
const record = commands['claim.record']
const link = commands['claim.link_crm']

function milestone(status, extra = {}) {
  return {
    id: `milestone/${status}`, claimId: submission.id, status, occurredAt: '2026-02-11T10:00:00Z',
    evidence: `source/${status}`, ...extra,
  }
}

test('a draft reserves its subject and becomes a shared claim only with original evidence', () => {
  const book = bookWithMembership()
  const { evidence, occurredAt, ...proposal } = submission
  const prepared = draft(book, proposal, sales)
  assert.equal(prepared.status, 'draft')
  assert.equal(prepared.preparedBy, sales.actor)
  assert.equal(prepared.occurredAt, undefined)
  assert.match(prepared.disclosure, /referral fee/)
  assert.deepEqual(draft(book, proposal, sales), prepared)
  assert.deepEqual(book.claims, [])
  assert.throws(() => record(book, { ...submission, evidence: ' ' }, owner), /evidence/)
  assert.throws(() => record(book, { ...submission, termsId: 'wrong' }, owner), /termsId/)
  assert.throws(() => record(book, { ...submission, customer: 'Other Co' }, owner), /already in use/)
  const input = { ...submission, work: 'vendor', assignedActor: owner.actor, dueAt: '2026-02-13T10:00:00Z' }
  const result = record(book, input, owner)
  assert.deepEqual(book.claims, [{ ...submission, termsId: 'agency-terms' }])
  assert.equal(result.actor, sales.actor)
  assert.equal(result.recordedBy, owner.actor)
  assert.equal(result.expiresAt, '2026-03-12T10:00:00.000Z')
  assert.equal(result.contactConsent, 'account_only')
  assert.equal(result.assignedActor, owner.actor)
  assert.equal(result.dueAt, input.dueAt)
  assert.deepEqual(record(book, input, owner), result)
  assert.equal(book.extra['claims.submissions'].length, 1)
  assert.throws(() => record(book, { ...input, evidence: 'changed' }, owner), /already in use/)
})

test('the company records an introduction by an agency whose only contact reads the statements', () => {
  const book = bookWithMembership()
  book.partners[0].contacts = [{ email: sales.actor, role: 'finance' }]
  assert.equal(record(book, submission, owner).actor, sales.actor)
  assert.throws(() => record(bookWithMembership(), { ...submission, actor: 'rep@other.test' }, owner), /Verified sales contact/)
  assert.throws(() => record(book, { ...submission, id: 'own' }, { ...sales, role: 'finance' }), /Verified sales contact/)
})

test('submission authorship uses the authenticated, active sales contact and membership scope', () => {
  const book = bookWithMembership()
  const other = { ...submission, partnerId: 'other-agency', actor: 'rep@other.test' }
  assert.throws(() => record(book, other, sales), /Verified sales contact/)
  assert.throws(() => record(book, submission, { ...sales, role: 'finance' }), /Verified sales contact/)
  assert.throws(() => record(book, { ...submission, actor: owner.actor }, owner), /Verified sales contact/)
  assert.throws(() => record(book, { ...submission, assignedActor: owner.actor }, sales), /Owner/)
  assert.throws(() => record(book, { ...submission, occurredAt: '2026-02-30T10:00:00Z' }, sales), /ISO UTC/)
  assert.deepEqual(book.extra, {})
  book.partners[0].endedAt = '2026-02-11T00:00:00Z'
  assert.throws(() => record(book, submission, sales), /not active/)
  assert.equal(record(book, submission, owner).actor, sales.actor)
})

test('a partner’s own entry counts from when it was entered and the company vouches for an earlier date', () => {
  const book = bookWithMembership()
  const at = (ctx, day) => ({ ...ctx, now: `2026-02-${day}T10:00:00Z` })
  const other = { ...sales, actor: 'rep@other.test', partnerId: 'other-agency' }
  const sale = { customer: 'Example Co', offering: 'Pro', id: 'pay', saleId: 'pay', kind: 'sale', mode: 'live',
    cents: 10000, occurredAt: '2026-02-14T10:00:00Z', evidence: 'bank/1' }
  record(book, { ...submission, id: 'first', occurredAt: '2026-02-09T10:00:00Z' }, at(sales, 11))
  record(book, { ...submission, id: 'second', partnerId: other.partnerId, actor: other.actor, occurredAt: '2026-01-20T10:00:00Z' }, at(other, 12))
  const reconcile = day => billing['source.reconcile'](book, { facts: [sale] }, at(owner, day))
  reconcile(16)
  assert.equal(decide(book, 'pay').claimId, 'first')

  // A late entry still earns when the payment was not on file yet, and the ruling says it came late.
  book.claims.length = 0
  record(book, { ...submission, id: 'before-close' }, at(sales, 15))
  assert.match(decide(book, 'pay').reason, /registration claim selected .* entered it after the first payment/)
  book.claims.length = 0
  record(book, { ...submission, id: 'after-close' }, at(sales, 17))
  assert.equal(decide(book, 'pay').claimId, null)
  assert.match(decide(book, 'pay').reason, /claim\.explain/)
  record(book, { ...submission, id: 'confirmed', evidence: 'our-inbox/8' }, at(owner, 18))
  assert.equal(decide(book, 'pay').claimId, 'confirmed')

  // The company's own opportunity can predate the entry and still postdate the date the partner gave.
  const opened = { id: 'crm', claimId: 'after-close', status: 'declined', exclusion: 'existing_opportunity',
    since: '2026-02-12T10:00:00Z', occurredAt: '2026-02-18T10:00:00Z', evidence: 'crm/8' }
  assert.equal(record(book, opened, at(owner, 18)).exclusion, 'existing_opportunity')
})

test('a payment that takes the place of another, or an older one, does not make a late entry earn', () => {
  const at = (ctx, day) => ({ ...ctx, now: `2026-02-${day}T10:00:00Z` })
  const sale = { customer: 'Example Co', offering: 'Pro', id: 'pay', saleId: 'pay', kind: 'sale', mode: 'live',
    cents: 10000, occurredAt: '2026-02-14T10:00:00Z', evidence: 'bank/1' }
  const next = { ...sale, id: 'pay-2', saleId: 'pay-2', evidence: 'bank/2' }
  const withdrawn = [{ id: 'pay', cents: 0, reason: 'Recorded again', evidence: 'note' }]
  const credited = (precedence, first, change) => {
    const book = bookWithMembership()
    book.terms[0].precedence = precedence
    billing['source.reconcile'](book, { facts: [{ ...sale, ...first }] }, at(owner, 15))
    record(book, submission, at(sales, 16))
    billing['source.reconcile'](book, change, at(owner, 17))
    return ['pay', 'pay-2'].map(id => decide(book, id).claimId)
  }
  for (const precedence of ['first', 'introduction', 'code', 'introduction-code-link']) {
    // One payment recorded again, the second time as the claim writes the customer.
    for (const first of [{}, { customer: 'EXAMPLE CO LTD.' }]) {
      assert.deepEqual(credited(precedence, first, { corrections: withdrawn, facts: [next] }), [null, null], precedence)
    }
    assert.deepEqual(credited(precedence, {}, { facts: [{ ...next, occurredAt: '2026-02-12T10:00:00Z' }] }), [null, null], precedence)
    // Somebody else's payment, and one withdrawn long before, say nothing about this customer.
    assert.deepEqual(credited(precedence, { customer: 'Birch' }, { facts: [next] }), [null, submission.id], precedence)
    assert.deepEqual(credited(precedence, { occurredAt: '2026-02-11T10:00:00Z' }, { corrections: withdrawn, facts: [next] }), [null, submission.id], precedence)
  }
})

test('contact details require explicit evidenced consent and sharing alone cannot record delegated outreach', () => {
  const book = bookWithMembership()
  const contact = { contactEmail: 'buyer@example.test', contactName: 'Buyer' }
  assert.throws(() => record(book, { ...submission, ...contact }, sales), /evidenced consent/)
  assert.throws(() => record(book, { ...submission, ...contact, contactConsent: 'share' }, sales), /contactConsentEvidence/)
  assert.equal(book.claims.length, 0)
  const intro = {
    ...submission, ...contact, kind: 'introduction',
    contactConsent: 'share', contactConsentEvidence: 'attestation/21',
  }
  const receipt = record(book, intro, sales)
  assert.equal(receipt.recordedBy, sales.actor)
  assert.equal(receipt.contactConsent, 'share')
  record(book, milestone('qualified'), owner)
  assert.equal(link(book, { claimId: submission.id }, owner).contactEmail, contact.contactEmail)
  const transport = milestone('transport', {
    sender: owner.actor, transportRef: 'message/1', transportStatus: 'acknowledged',
  })
  assert.throws(() => record(book, transport, owner), /outreach consent/)

  const second = { ...intro, id: 'outreach-introduction', contactConsent: 'outreach' }
  record(book, second, sales)
  const attempted = { ...transport, claimId: second.id, transportStatus: 'unknown' }
  assert.equal(record(book, attempted, owner).transportStatus, 'unknown')
  assert.equal(record(book, attempted, owner).sender, owner.actor)
  assert.equal(book.extra['claims.milestones'].length, 2)
})

test('CRM preparation and evidence reconciliation preserve account-only scope and financial facts', () => {
  const book = bookWithMembership()
  record(book, { ...submission, context: 'Account information' }, sales)
  const prepare = { claimId: submission.id }
  assert.throws(() => link(book, prepare, owner), /qualification/)
  assert.throws(() => record(book, milestone('qualified'), sales), /Owner/)
  record(book, milestone('qualified'), owner)
  assert.throws(() => link(book, prepare, sales), /Owner/)
  const packet = link(book, prepare, owner)
  assert.equal(packet.status, 'prepared')
  assert.equal(packet.deliveryKey, submission.id)
  assert.equal(packet.customer, submission.customer)
  assert.equal(packet.contactConsent, 'account_only')
  assert.equal(packet.context, undefined)
  assert.equal(packet.contactEmail, undefined)
  assert.equal(packet.actor, undefined)
  assert.equal(book.extra['claims.crm'], undefined)

  const reconciliation = {
    ...prepare, externalRef: 'prospect:42', readBackRef: 'prospect:42',
    deliveryEvidence: 'crm/work-97', readBackEvidence: 'crm/read-122', readBackAt: owner.now,
  }
  assert.throws(() => link(book, { ...prepare, externalRef: 'prospect:42' }, owner), /readBackRef/)
  assert.throws(() => link(book, { ...reconciliation, readBackRef: 'mismatch' }, owner), /Matching CRM/)
  assert.throws(() => link(book, { ...reconciliation, readBackEvidence: reconciliation.deliveryEvidence }, owner), /independent/)
  assert.equal(book.extra['claims.crm'], undefined)
  const linked = link(book, reconciliation, owner)
  assert.equal(linked.status, 'linked')
  assert.equal(linked.externalRef, reconciliation.externalRef)
  assert.deepEqual(link(book, prepare, owner), linked)
  assert.deepEqual(link(book, reconciliation, owner), linked)
  assert.equal(book.extra['claims.crm'].length, 1)

  record(book, milestone('stage', { stage: 'Negotiation' }), owner)
  record(book, milestone('won'), owner)
  assert.deepEqual(book.extra['claims.milestones'].map(row => row.status), ['qualified', 'stage', 'won'])
  assert.deepEqual(book.facts, [])
  assert.deepEqual(book.decisions, [])
  assert.deepEqual(book.lines, [])
})

test('CRM history survives repeated withdrawals and correction still requires current qualification', () => {
  const book = bookWithMembership()
  record(book, submission, sales)
  record(book, milestone('qualified'), owner)
  const claimId = submission.id
  const read = commands['claim.read_crm']
  const proof = (ref, now) => ({
    claimId, externalRef: ref, readBackRef: ref, deliveryEvidence: 'receipt/' + ref,
    readBackEvidence: 'read/' + ref, readBackAt: now,
  })
  const withdraw = { claimId, action: 'withdraw', expectedRef: 'A', reason: 'Wrong account on A' }
  const second = { ...owner, now: '2026-02-12T10:01:00Z' }
  const third = { ...owner, now: '2026-02-12T10:02:00Z' }
  const correction = { ...withdraw, action: 'correct', reason: 'Host matched B to the account', ...proof('B', second.now) }
  assert.throws(() => read(book, { claimId }, sales), /Owner/)
  assert.throws(() => read(book, { claimId, partnerId: sales.partnerId }, owner), /Unexpected/)
  assert.throws(() => link(book, withdraw, owner), /current linked/)
  const original = link(book, proof('A', owner.now), owner)
  assert.throws(() => link(book, correction, second), /withdrawn reference/)
  assert.throws(() => link(book, { ...withdraw, reason: ' ' }, owner), /reason/)
  assert.throws(() => link(book, { ...withdraw, expectedRef: 'B' }, owner), /current linked/)
  assert.throws(() => link(book, { ...withdraw, ...proof('B', owner.now) }, owner), /Unexpected/)
  const first = link(book, withdraw, owner)
  assert.throws(() => link(book, { ...correction, readBackAt: third.now }, second), /future/)
  assert.throws(() => link(book, { ...correction, ...proof('A', second.now) }, second), /different/)
  const replacement = link(book, correction, second)
  const titles = () => milestones(book, book.claims[0]).map(event => event.title)
  assert.deepEqual(titles().slice(-3), ['Previous CRM link', 'CRM link withdrawn', 'Linked in CRM'])
  record(book, milestone('declined', { occurredAt: second.now }), second)
  const again = link(book, { ...withdraw, expectedRef: 'B', reason: 'Duplicate account B' }, second)
  assert.throws(() => link(book, { ...correction, expectedRef: 'B', ...proof('C', third.now) }, third), /qualification/)
  assert.deepEqual(read(book, { claimId }, third), {
    claimId, status: 'withdrawn', current: null, history: [original, first, replacement, again],
  })
  assert.deepEqual(link(book, { claimId }, third), again)
  assert.equal(titles().includes('Linked in CRM'), false)
})
