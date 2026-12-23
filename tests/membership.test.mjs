import assert from 'node:assert/strict'
import { test } from 'node:test'
import { commands } from '../src/rattan/membership/index.ts'
import { recipientSignIn } from '../src/rattan/membership/sign-in.ts'
import { emptyBook } from '../src/rattan/model.ts'

const day = date => `2026-12-${date}T12:00:00Z`
const owner = { actor: 'owner@example.test', role: 'owner', now: day('13'), origin: 'https://partners.example.test' }
const contact = (actor, role = 'sales', partnerId) => ({ ...owner, actor, role, partnerId })
const call = (book, name, input = {}, ctx = owner) => commands[`partner.${name}`](book, input, ctx)

function fixture() {
  const book = emptyBook()
  const terms = {
    id: 'agency-v1', programme: 'programme', track: 'agency', offering: 'product',
    effectiveAt: day('01'), windowDays: 30, holdDays: 7, renewalDays: 90,
    rateBps: 2000, bounty: 0, minimum: 0, disclosure: 'Disclose the commission.',
    precedence: 'introduction', bountyRefund: 'prorate',
  }
  book.terms.push(terms, { ...terms, id: 'affiliate-v1', track: 'affiliate' })
  return book
}

const invite = {
  id: 'invite /?##', partnerId: 'agency-A', name: 'Agency A', termsId: 'agency-v1',
  email: ' Owner.Agent@Example.Test ', role: 'sales', expiresAt: day('15'),
}
const recipient = contact('owner.agent@example.test')
const assent = { inviteId: invite.id, termsId: invite.termsId, evidence: 'session-receipt/1' }

test('prepare, deliver with evidence, and accept the exact displayed version', () => {
  const book = fixture()
  const prepared = call(book, 'invite', invite)
  assert.equal(prepared.invitation.deliveryStatus, 'prepared')
  assert.equal(prepared.delivery.to, recipient.actor)
  assert.equal(new URL(prepared.delivery.url).searchParams.get('inviteId'), invite.id)
  assert.equal(book.partners.length, 0)
  assert.throws(() => call(book, 'invite', { id: invite.id, deliveryStatus: 'sent' }), /evidence/)
  const receipt = { id: invite.id, deliveryStatus: 'sent', evidence: 'transport-receipt/879' }
  call(book, 'invite', receipt)
  call(book, 'invite', receipt)
  assert.equal(call(book, 'invite', invite).delivery, null)
  assert.throws(() => call(book, 'read', { inviteId: invite.id }, contact('other@example.test')), /unavailable/)
  assert.throws(() => call(book, 'record_acceptance', { ...assent, actor: recipient.actor }), /unavailable/)
  assert.throws(() => call(book, 'record_acceptance', { ...assent, termsId: 'affiliate-v1' }, recipient), /displayed terms/)
  assert.equal(call(book, 'read', { inviteId: invite.id }, recipient).terms.id, 'agency-v1')
  const acceptance = call(book, 'record_acceptance', assent, recipient)
  assert.deepEqual(call(book, 'record_acceptance', assent, recipient), acceptance)
  assert.equal(acceptance.actor, recipient.actor)
  assert.equal(book.partners.length, 1)

  book.terms.push({ ...book.terms[0], id: 'agency-v2', rateBps: 1500, effectiveAt: day('14') })
  const later = { ...owner, now: day('14') }
  call(book, 'invite', { ...invite, id: 'revised', termsId: 'agency-v2' }, later)
  call(book, 'record_acceptance', { inviteId: 'revised', termsId: 'agency-v2', evidence: 'session-receipt/2' },
    { ...recipient, now: day('14') })
  const view = call(book, 'read', { inviteId: invite.id })
  assert.equal(view.terms.rateBps, 2000)
  assert.equal(view.acceptance.evidence, assent.evidence)
  assert.equal(view.source.deliveries.length, 1)
  assert.equal(book.partners[0].termsId, 'agency-v2')
})

test('an invitation prepared on this computer says not to deliver it, and a hosted one replaces it', async () => {
  const book = fixture(), local = { ...owner, origin: 'http://rattan.localhost:8700' }
  const db = { prepare: () => ({ bind: () => ({ first: async () => null }) }) }
  assert.equal(call(book, 'invite', invite, local).delivery.url.startsWith(local.origin), true)
  for (const { warning } of [call(book, 'invite', invite, local).delivery, call(book, 'invite', invite).delivery]) assert.match(warning, /^Do not deliver this link/)
  // Read later on the hosted copy, the saved address is still the local one.
  assert.match((await recipientSignIn(db, book, invite.id, owner.origin, owner.now)).next, /deliveryStatus failed.*resendOf/)
  call(book, 'invite', { id: invite.id, deliveryStatus: 'failed', evidence: 'local address' })
  assert.equal(call(book, 'invite', { ...invite, id: 'hosted', resendOf: invite.id }).delivery.warning, undefined)
  assert.match((await recipientSignIn(db, book, 'hosted', owner.origin, owner.now)).next, /Give sign-in access/)
})

test('application approval and invitation reconcile to one membership per verified email and track', () => {
  const book = fixture()
  const application = {
    applicationId: 'application-3', formId: 'agency-form', partnerId: 'application-partner', name: 'Agency A',
    termsId: invite.termsId, email: recipient.actor, role: 'sales', outcome: 'pending', evidence: 'form-submission/3',
  }
  const applyAssent = { applicationId: application.applicationId, termsId: invite.termsId, evidence: 'assent/app' }
  call(book, 'set_membership', application)
  assert.throws(() => call(book, 'record_acceptance', applyAssent, recipient), /not approved/)
  const approval = { ...application, outcome: 'approved', evidence: 'review/3' }
  assert.throws(() => call(book, 'set_membership', approval), /verified identity/)
  call(book, 'set_membership', { ...approval, identityEvidence: 'email-verification/3' })
  // An offer taken back cannot be accepted through its application either, until a new one is prepared.
  call(book, 'invite', { ...invite, id: 'first-offer', applicationId: application.applicationId })
  const back = { id: 'first-offer', withdraw: true, evidence: 'note/changed-plan' }
  assert.throws(() => call(book, 'invite', { ...back, deliveryStatus: 'sent' }), /send only id, withdraw true and evidence/)
  call(book, 'invite', back)
  assert.throws(() => call(book, 'record_acceptance', applyAssent, recipient), /offer for this application was withdrawn/)
  assert.equal(call(book, 'read', { applicationId: application.applicationId }, recipient).status, 'revoked')
  const prepared = call(book, 'invite', { ...invite, applicationId: application.applicationId })
  assert.equal(prepared.invitation.partnerId, application.partnerId)
  call(book, 'record_acceptance', assent, recipient)
  call(book, 'record_acceptance', applyAssent, recipient)
  assert.deepEqual(book.partners.map(partner => partner.id), [application.partnerId])
  const detail = call(book, 'read', { partnerId: application.partnerId })
  assert.deepEqual(detail.history.filter(entry => entry.kind === 'application').map(entry => entry.outcome),
    ['pending', 'approved'])
  call(book, 'invite', { ...invite, id: 'affiliate-invite', partnerId: 'affiliate-A', termsId: 'affiliate-v1' })
  call(book, 'record_acceptance', { ...assent, inviteId: 'affiliate-invite', termsId: 'affiliate-v1' }, recipient)
  assert.equal(book.partners.length, 2)
})

test('expiry, ambiguous delivery and an evidenced resend remain visible', () => {
  const book = fixture()
  call(book, 'invite', invite)
  call(book, 'invite', { id: invite.id, deliveryStatus: 'unknown', evidence: 'transport-attempt/1' })
  const resend = { ...invite, id: 'replacement', resendOf: invite.id, expiresAt: day('18') }
  assert.throws(() => call(book, 'invite', resend), /expired invitation or a recorded failure/)
  const later = { ...owner, now: invite.expiresAt }
  assert.equal(call(book, 'read', { inviteId: invite.id }, later).source.status, 'expired')
  assert.throws(() => call(book, 'record_acceptance', assent, { ...recipient, now: later.now }), /no longer open/)
  assert.equal(call(book, 'invite', resend, later).delivery.to, recipient.actor)
  assert.equal(call(book, 'read', { inviteId: invite.id }, later).source.status, 'superseded')
  assert.equal(call(book, 'read', { inviteId: resend.id }, later).source.resendOf, invite.id)
})

test('flat historical import, selective access, and ending preserve evidence and applied terms', () => {
  const book = fixture()
  const historical = {
    id: 'old-agency', name: 'Old Agency', termsId: 'agency-v1', acceptedAt: day('04'),
    evidence: 'agreement/5', ownerEmail: 'lead@example.test',
    contacts: [{ email: ' Sales@Example.Test ', role: 'sales' }, { email: 'billing@example.test', role: 'finance' }],
  }
  const sales = contact('sales@example.test', 'sales', historical.id)
  call(book, 'set_membership', historical)
  call(book, 'set_membership', historical)
  assert.equal(book.partners[0].contacts[0].email, sales.actor)
  assert.throws(() => call(book, 'set_membership', { ...historical, id: 'duplicate' }), /another membership/)
  assert.throws(() => call(book, 'set_membership', { ...historical, id: 'bad', acceptedAt: '2026-02-30T00:00:00Z' }), /ISO UTC/)
  assert.throws(() => call(book, 'read', {}, { ...sales, role: 'finance' }), /unavailable/)
  assert.throws(() => call(book, 'read', { partnerId: 'another' }, sales), /unavailable/)
  assert.throws(() => call(book, 'set_membership', { id: historical.id, endedAt: owner.now, evidence: 'case/7' }, sales),
    /Owner access/)
  assert.throws(() => call(book, 'invite', invite, sales), /Owner access/)
  const end = { id: historical.id, endedAt: owner.now, evidence: 'case/7' }
  book.terms.push({ ...book.terms[0], id: 'carried-agency-terms' })
  book.claims.push({ id: 'claim/4', partnerId: historical.id, customer: 'private-customer', offering: 'product',
    kind: 'introduction', occurredAt: day('05'), evidence: 'introduction/4', actor: sales.actor,
    termsId: 'carried-agency-terms' })
  call(book, 'set_membership', end)
  call(book, 'set_membership', historical)
  const scoped = call(book, 'read', {}, sales)
  assert.equal(scoped.partner.endedAt, owner.now)
  assert.deepEqual(scoped.termsHistory.map(terms => terms.id), [historical.termsId, 'carried-agency-terms'])
  assert.doesNotMatch(JSON.stringify(scoped), /billing@example.test|agreement\/5|case\/7|private-customer/)
  const detail = call(book, 'read', { partnerId: historical.id })
  assert.equal(detail.ownerEmail, historical.ownerEmail)
  assert.equal(detail.partner.evidence, historical.evidence)
  assert.equal(detail.history.find(entry => entry.kind === 'end').evidence, end.evidence)
  assert.throws(() => call(book, 'invite', { ...invite, partnerId: historical.id, email: sales.actor }), /has ended/)
})

test('revoking a contact denies stale access and an outstanding invitation cannot restore it', () => {
  const book = fixture()
  call(book, 'set_membership', {
    id: invite.partnerId, name: invite.name, termsId: invite.termsId, acceptedAt: day('04'),
    evidence: 'agreement/4', contacts: [{ email: recipient.actor, role: 'sales' }],
  })
  call(book, 'invite', invite)
  call(book, 'set_membership', {
    id: invite.partnerId, contacts: [{ email: 'remaining@example.test', role: 'sales' }], evidence: 'case/access-change',
  })
  assert.throws(() => call(book, 'read', {}, { ...recipient, partnerId: invite.partnerId }), /unavailable/)
  assert.equal(call(book, 'read', { inviteId: invite.id }).source.status, 'revoked')
  assert.throws(() => call(book, 'record_acceptance', assent, recipient), /no longer open/)
  assert.equal(book.partners[0].contacts.length, 1)
})
