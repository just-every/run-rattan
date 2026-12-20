import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computers } from './computer.mjs'
import { origin } from './close.mjs'
import { lab, operation, reader, code } from './recruitment.mjs'

const built = process.env.RATTAN_BUILT_WORKER === '1'
const baseline = built && process.env.RATTAN_BASE_WORKER
const now = () => new Date().toISOString()

test('Signed Monday read separates a resend, pending offer, native assent and first introduction across membership changes', async t => {
  const { state, write, current, lookup, read, report, accept, pending, first, offer, programme, window } = await lab(t)
  const { partner } = await computers(state)
  const { partnerId, termsId } = offer
  const record = (id, deliveryStatus) => write('partner.invite', { id, deliveryStatus, evidence: 'private-proof ' + first.url })
  const failed = await record(offer.id, 'failed')
  const repeat = await write('partner.invite', { ...offer, id: 'again', resendOf: offer.id })
  await record('again', 'unknown')
  const sent = await record('again', 'sent')
  const open = await pending()
  const before = await current()
  const waiting = await report()
  assert.deepEqual(waiting.pageTotals, { offers: 3, partners: 2, acceptedOffers: 0, acceptedPartners: 0,
    partnersWithClaim: 0, partnersWithIntroduction: 0, firstIntroductionsInWindow: 0 })
  assert.deepEqual(waiting.offers.map(row => [row.inviteId, row.offeredAt, row.status, row.delivery, row.assent]), [
    [offer.id, first.at, 'superseded', { status: 'failed', recordedAt: failed.deliveries[0].at, recordCount: 1 }, null],
    ['again', repeat.invitation.at, 'open', { status: 'sent', recordedAt: sent.deliveries[1].at, recordCount: 2 }, null],
    ['pending', open.invitation.at, 'open', { status: 'prepared', recordedAt: null, recordCount: 0 }, null],
  ])
  assert.equal(waiting.offers[1].resendOf, offer.id)
  assert.equal(waiting.offers[1].expiresAt, repeat.invitation.expiresAt)
  assert.ok(waiting.partners.every(row => row.membership === null && row.firstClaim === null))
  assert.equal(await current(), before)

  await accept(partner, repeat.delivery.url, termsId)
  const recipient = { ...partner.token, scope: 'rattan:partner:read' }
  const { result: receipt } = (await state.tool('partner.record_acceptance',
    { data: { inviteId: 'again', termsId } }, recipient)).structuredContent
  assert.equal(receipt.actor, offer.email)
  assert.equal(receipt.at, (await lookup('again')).acceptance.at)
  const submitted = { partnerId, actor: offer.email, customer: 'private-account', offering: programme.offering,
    kind: 'introduction', contactConsent: 'share', contactEmail: 'private-contact@example.test', contactConsentEvidence: 'private-permission' }
  await write('claim.draft', { ...submitted, id: 'private-draft' })
  const accepted = await report()
  assert.equal(accepted.offers[0].assent, null)
  assert.equal(accepted.offers[1].status, 'accepted')
  assert.deepEqual(accepted.offers[1].assent, { source: 'invite', sourceId: 'again', termsId, at: receipt.at })
  assert.deepEqual(accepted.partners[0], { partnerId, membership: { status: 'active', termsId, acceptedAt: receipt.at, endedAt: null },
    firstClaim: null, firstIntroduction: null })
  assert.equal(accepted.partners[1].membership, null)

  const reg = await write('claim.record', { ...submitted, id: 'reg', kind: 'registration', occurredAt: receipt.at, evidence: 'private-note' })
  const registered = await report()
  assert.equal(registered.partners[0].firstClaim.kind, 'registration')
  assert.equal(registered.partners[0].firstIntroduction, null)
  assert.equal(registered.pageTotals.partnersWithIntroduction, 0)
  const earlier = reg.recordedAt
  const later = await write('claim.record', { ...submitted, id: 'later', occurredAt: now(), evidence: 'private-follow-up' })
  assert.ok(earlier < later.occurredAt)
  const { revision } = (await state.tool('partner.read', { data: { partnerId } }, recipient)).structuredContent
  const intro = await write('claim.record', { ...submitted, id: 'intro', occurredAt: earlier,
    evidence: 'private-introduction' }, { ...partner.token, scope: 'rattan:claim:manage' }, revision)
  assert.equal(intro.recordedBy, offer.email)
  assert.ok(intro.recordedAt > later.recordedAt)
  const compare = (await report()).partners[0]
  assert.deepEqual(compare.firstClaim, { claimId: reg.id, kind: 'registration', termsId, occurredAt: reg.occurredAt, recordedAt: reg.recordedAt })
  assert.deepEqual(compare.firstIntroduction, { claimId: 'intro', kind: 'introduction', termsId, occurredAt: earlier, recordedAt: intro.recordedAt })
  assert.deepEqual((await report({ start: first.at, end: first.at })).offers, [accepted.offers[0]])
  assert.deepEqual((await report({ start: repeat.invitation.at, end: repeat.invitation.at })).offers, [accepted.offers[1]])

  const endedAt = now()
  await write('partner.set_membership', { id: partnerId, endedAt, evidence: 'private-end' })
  const final = await report()
  assert.deepEqual(final.pageTotals, { offers: 3, partners: 2, acceptedOffers: 1, acceptedPartners: 1,
    partnersWithClaim: 1, partnersWithIntroduction: 1, firstIntroductionsInWindow: 1 })
  assert.deepEqual(accepted.offers.map(row => row.recipientHasOfferedRole), [true, true, false])
  assert.deepEqual(final.offers, accepted.offers.map(row => ({ ...row, recipientHasOfferedRole: false })))
  assert.deepEqual(final.partners[0], { ...compare, membership: { ...compare.membership, status: 'ended', endedAt } })
  assert.equal(code(await state.tool('partner.read', { data: { partnerId } }, recipient)), 'forbidden')
  const page = await read({ ...window, limit: 2 })
  const { revision: snapshot, result: start } = page.structuredContent
  const next = { ...window, limit: 2, offset: start.nextOffset }
  const end = (await read(next, reader, snapshot)).structuredContent.result
  assert.deepEqual([...start.offers, ...end.offers], final.offers)
  assert.deepEqual([...start.partners, ...end.partners], final.partners)
  assert.equal(end.nextOffset, null)
  t.diagnostic(JSON.stringify({ name: 'rattan.' + operation, arguments: { data: window }, pageTotals: final.pageTotals,
    next: { data: next, revision: snapshot } }))
  if (baseline) {
    await state.reopen(baseline)
    assert.equal((await lookup('again')).acceptance.at, receipt.at)
    const list = await state.call('tools/list', {}, reader)
    assert.ok(!list.tools.some(tool => tool.name === 'rattan.' + operation))
  }
  await state.reopen()
  const restored = await report()
  assert.deepEqual(restored.offers, final.offers)
  assert.deepEqual(restored.partners, final.partners)
  assert.equal(await current(), snapshot)
})

test('An approved application with the same ID and an existing membership do not accept an invitation', async t => {
  const { state, write, offer, report, accept, lookup } = await lab(t)
  const { partner } = await computers(state)
  const { partnerId, termsId, name, email, role } = offer
  await write('partner.set_membership', { partnerId, termsId, name, email, role, applicationId: offer.id,
    formId: 'form', outcome: 'approved', evidence: 'private-form', identityEvidence: 'private-match' })
  await accept(partner, origin + '/partner/invitations?applicationId=' + offer.id, termsId)
  const acceptedAt = (await state.tool('partner.read', { data: { applicationId: offer.id } })).structuredContent.result.acceptance.at
  assert.equal((await lookup(offer.id)).acceptance, null)
  await write('claim.record', { id: 'register', actor: email, partnerId, kind: 'registration', occurredAt: acceptedAt,
    customer: 'private-customer', offering: 'Annual', evidence: 'private-claim' })
  const result = await report()
  assert.equal(result.offers[0].assent, null)
  assert.equal(result.offers[0].status, 'open')
  assert.deepEqual(result.partners[0].membership, { status: 'active', acceptedAt, termsId, endedAt: null })
  assert.equal(result.partners[0].firstClaim.kind, 'registration')
  assert.equal(result.pageTotals.acceptedPartners, 0)
  assert.equal(result.pageTotals.partnersWithIntroduction, 0)
  await write('partner.set_membership', { id: partnerId, evidence: 'private-replace', contacts: [{ email: 'other@example.test', role }] })
  assert.equal((await report()).offers[0].status, 'revoked')
})

test('Two accepted versions count one partner and preserve the earlier claim and its original terms', async t => {
  const { state, write, offer, programme, url, report, accept } = await lab(t)
  const { partner } = await computers(state)
  await accept(partner, url, offer.termsId)
  const claim = { actor: offer.email, partnerId: offer.partnerId, kind: 'introduction', occurredAt: now(),
    customer: 'private-account', offering: programme.offering, evidence: 'private-claim' }
  await write('claim.record', { ...claim, id: 'z-tie' })
  await write('claim.record', { ...claim, id: 'a-tie' })
  const version = await write('programme.publish', { ...programme, id: 'terms-v2', effectiveAt: '2026-02-01' })
  const second = await write('partner.invite', { ...offer, id: 'renew', termsId: version.id })
  await accept(partner, second.delivery.url, version.id)
  const result = await report()
  assert.deepEqual(result.offers.map(row => [row.termsId, row.assent.termsId]), [[offer.termsId, offer.termsId], ['terms-v2', 'terms-v2']])
  assert.equal(result.pageTotals.acceptedOffers, 2)
  assert.equal(result.pageTotals.acceptedPartners, 1)
  const [row] = result.partners
  assert.equal(row.membership.termsId, 'terms-v2')
  assert.equal(row.firstIntroduction.termsId, offer.termsId)
  assert.equal(row.firstIntroduction.claimId, 'a-tie')
  const later = await report({ start: second.invitation.at })
  assert.deepEqual(later.partners, result.partners)
  assert.equal(later.pageTotals.firstIntroductionsInWindow, 0)
})

test('A prior agreement and contact-shaped references stay separate from an invitation response', async t => {
  const { write, report, offer, first } = await lab(t)
  const email = 'private-contact@example.test'
  const partnerId = email
  const acceptedAt = '2026-01-02T00:00:00Z'
  await write('partner.set_membership', { id: partnerId, name: email, termsId: offer.termsId, acceptedAt,
    evidence: 'private-agreement', contacts: [{ email, role: 'sales' }] })
  await write('claim.record', { id: first.url, partnerId, actor: email, customer: 'private-account', offering: 'Annual',
    kind: 'introduction', occurredAt: acceptedAt, evidence: 'private-note' })
  await write('partner.invite', { ...offer, partnerId, name: email, email, id: first.url })
  const result = await report()
  const row = result.partners[1]
  const invite = result.offers[1]
  assert.equal(invite.assent, null)
  assert.equal(result.pageTotals.acceptedPartners, 0)
  assert.equal(row.membership.acceptedAt, acceptedAt)
  assert.equal(row.firstIntroduction.occurredAt, '2026-01-02T00:00:00.000Z')
  assert.equal(result.pageTotals.firstIntroductionsInWindow, 0)
  assert.equal(invite.partnerId, row.partnerId)
  assert.notEqual(row.partnerId, partnerId)
  assert.notEqual(row.firstIntroduction.claimId, first.url)
  assert.deepEqual((await report({ start: invite.offeredAt })).offers, [invite])
})
