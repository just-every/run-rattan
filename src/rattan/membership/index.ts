/**
 * PARTNER-002. For example, the company can call partner.invite with
 * { id: 'invite-1', partnerId: 'partner-1', name: 'Example Agency',
 *   email: 'agent@example.test', role: 'sales', termsId: 'agency-v1',
 *   expiresAt: '2026-12-20T12:00:00Z' }.
 *
 * Record { id, deliveryStatus: 'unknown', evidence } before sending the returned
 * delivery material once through the authorized channel. Then record the observed
 * result by calling partner.invite with { id, deliveryStatus, evidence }. A resend uses a new id and resendOf, and repeats the offer.
 * To take back an offer nobody accepted pass { id, withdraw: true, evidence }.
 * The URL selects an invitation. The host authenticates its named recipient
 * at /partner/invitations and reconciles any ambiguous transport attempt
 * before using replacement delivery material.
 *
 * partner.read accepts partnerId, inviteId, or applicationId. The company can
 * also list records with limit and offset. An authenticated recipient accepts
 * the displayed version with { inviteId, termsId, evidence } or the equivalent
 * approved applicationId. The host supplies evidence of the actual action.
 *
 * partner.set_membership takes a flat historical Partner, optionally with
 * ownerEmail and acceptedBy. To end a membership pass { id, endedAt, evidence },
 * with laterPayments 'none' when its customers' payments from then on earn it nothing.
 * To move it to another level pass { id, termsId, changedAt, evidence }.
 * To edit its grants pass { id, contacts, evidence }, with optional name or
 * ownerEmail. Application outcomes take { applicationId, formId, partnerId,
 * name, email, role, termsId, outcome, evidence, identityEvidence }.
 * The host verifies form provenance and identity evidence before approval.
 */
import { isCompany } from '../access.ts'
import { offeredBeforeReturn, wentBack } from '../migration/went-back.ts'
import type { Book, Command, Commands, Context, Partner } from '../model.ts'
import {
  acceptanceFor, append, authenticated, contact, currentApplications, localAddress, noContact,
  optional, companyActor, ownerEmail, records, required, terms, utc,
} from './records.ts'
import type { Application, Delivery, Invite, Offer } from './records.ts'
import { termsChanges } from './levels.ts'
import { offerInput, routeOffer, sameOffer, setMembership } from './set.ts'
import { withdrawal, withdrawInvite } from './withdraw.ts'

function invitations(book: Book): Invite[] {
  return records(book).filter(entry => entry.kind === 'invite')
}

export function deliveryHistory(book: Book, id: string): Delivery[] {
  return records(book).filter((entry): entry is Delivery =>
    entry.kind === 'delivery' && entry.inviteId === id)
}

function offerAccessChanged(book: Book, source: Invite | Application, partnerId: string): boolean {
  const ledger = records(book)
  return ledger.slice(ledger.indexOf(source) + 1).some(entry =>
    entry.kind === 'access' && entry.partnerId === partnerId &&
    entry.previous.contacts.some(grant => grant.email.trim().toLowerCase() === source.email) &&
    !entry.current.contacts.some(grant =>
      grant.email.trim().toLowerCase() === source.email && grant.role === source.role))
}

// Use the same eligibility for the recipient's offer screen and the native write.
function eligibility(book: Book, source: Invite | Application) {
  const applications = currentApplications(book)
  if (source.kind === 'invite' && source.applicationId !== undefined) {
    const application = applications.find(entry => entry.id === source.applicationId)
    if (application?.outcome !== 'approved' || application.email !== source.email ||
        application.termsId !== source.termsId || application.role !== source.role ||
        application.partnerId !== source.partnerId) {
      return { blocked: 'Application is no longer approved for this offer', id: source.partnerId }
    }
  }
  // An approved application can be accepted by itself. An offer taken back closes that way too, until a new one is prepared.
  const offered = source.kind === 'application' ? invitations(book).filter(entry => entry.applicationId === source.id).at(-1) : undefined
  if (offered && withdrawal(book, offered.id)) return { blocked: 'The offer for this application was withdrawn', id: source.partnerId }
  const routed = { ...source }
  const member = routeOffer(book, routed, applications)
  const id = routed.partnerId
  const grant = member && contact(member, source.email)
  const blocked = member?.endedAt !== undefined ? 'Membership has ended'
    : (member ? wentBack(book, id) : offeredBeforeReturn(book, source)) ? 'This programme went back to its old tool'
    : offerAccessChanged(book, source, id) ? 'The offered access was changed'
    : grant && grant.role !== source.role ? 'Enrolment conflicts with the current role'
    : member && member.termsId !== source.termsId && [member.acceptedAt, ...termsChanges(book, id).map(change => change.at)]
      .some(at => Date.parse(source.at) < Date.parse(at))
      ? 'Membership terms have changed since this offer' : null
  return { blocked, id, member, grant }
}

export function inviteStatus(book: Book, invite: Invite, now: string) {
  if (acceptanceFor(book, 'invite', invite.id)) return 'accepted'
  if (withdrawal(book, invite.id)) return 'withdrawn'
  if (invitations(book).some(entry => entry.resendOf === invite.id)) return 'superseded'
  if (Date.parse(invite.expiresAt) <= Date.parse(now)) return 'expired'
  if (eligibility(book, invite).blocked) return 'revoked'
  return 'open'
}

function inviteView(book: Book, invite: Invite, now: string) {
  const deliveries = deliveryHistory(book, invite.id)
  return { ...invite, status: inviteStatus(book, invite, now),
    deliveryStatus: deliveries.at(-1)?.status ?? 'prepared', deliveries }
}

export const localInvitation = 'Do not deliver this link. Its address works only on the computer Rattan runs on, so the recipient cannot open it. ' +
  'Once Rattan has its own web address, record this invitation there as deliveryStatus failed with evidence, then prepare a new one with resendOf set to this id.'

function deliveryMaterial(invite: Invite) {
  return {
    to: invite.email,
    subject: 'Your partner programme invitation',
    text: `Review the programme terms and respond at ${invite.url}\nThis invitation expires at ${invite.expiresAt}.`,
    url: invite.url,
    termsId: invite.termsId,
    expiresAt: invite.expiresAt,
    ...(localAddress(invite.url) ? { warning: localInvitation } : {}),
  }
}

function preparedInvite(book: Book, invite: Invite, now: string) {
  const invitation = inviteView(book, invite, now)
  return structuredClone({ invitation,
    delivery: invitation.status === 'open' && invitation.deliveryStatus === 'prepared'
      ? deliveryMaterial(invite) : null })
}

function recordDelivery(book: Book, invite: Invite, status: unknown, evidence: string, actor: string, at: string) {
  if (status !== 'sent' && status !== 'failed' && status !== 'unknown') throw new Error('Invalid delivery status')
  const previous = deliveryHistory(book, invite.id)
  if (previous.some(entry => entry.status === status && entry.evidence === evidence)) {
    return structuredClone(inviteView(book, invite, at))
  }
  const latest = previous.at(-1)
  if (latest && latest.status !== 'unknown' && latest.status !== status) {
    throw new Error('Delivery is already resolved')
  }
  append(book, { kind: 'delivery', inviteId: invite.id, status, evidence, actor, at })
  return structuredClone(inviteView(book, invite, at))
}

// A recorded no-contact choice stops an invitation. If the person later asks
// for access themselves, partner.set_membership records it with that request.
function checkContactAllowed(book: Book, offer: Offer): void {
  if (noContact(book, offer.partnerId, offer.email)) {
    throw new Error('This partner asked not to be contacted, so no invitation was prepared. If they ask for access themselves, add their contact with partner.set_membership and that request as evidence')
  }
}

const invitePartner: Command = (book, input, ctx) => {
  const actor = companyActor(ctx)
  const at = utc(ctx.now, 'now')
  const id = required(input.id, 'id')
  const all = invitations(book)
  const previous = all.find(entry => entry.id === id)
  if (input.withdraw !== undefined) {
    if (!previous) throw new Error('Unknown invitation')
    withdrawInvite(book, previous, inviteStatus(book, previous, at), input, actor, at)
    return structuredClone(inviteView(book, previous, at))
  }
  if (input.deliveryStatus !== undefined) {
    if (!previous) throw new Error('Unknown invitation')
    return recordDelivery(book, previous, input.deliveryStatus, required(input.evidence, 'evidence'), actor, at)
  }
  if (previous && withdrawal(book, id)) throw new Error('This offer was withdrawn. Prepare a new one under a new id')
  const offer = offerInput(input, id, actor, at)
  checkContactAllowed(book, offer)
  if (previous && input.ownerEmail === undefined) offer.ownerEmail = previous.ownerEmail
  const expiresAt = utc(input.expiresAt, 'expiresAt')
  const resendOf = optional(input.resendOf, 'resendOf')
  const applicationId = optional(input.applicationId, 'applicationId')
  if (previous) {
    if (!sameOffer(previous, offer) || Date.parse(previous.expiresAt) !== Date.parse(expiresAt) ||
        previous.resendOf !== resendOf || previous.applicationId !== applicationId) {
      throw new Error('Invitation id already has a different offer')
    }
    return preparedInvite(book, previous, at)
  }
  if (Date.parse(expiresAt) <= Date.parse(at)) throw new Error('Invitation expiry must be in the future')
  const applications = currentApplications(book)
  const requestedOwner = offer.ownerEmail
  const member = routeOffer(book, offer, applications)
  checkContactAllowed(book, offer)
  if (input.ownerEmail !== undefined && offer.ownerEmail !== requestedOwner) {
    throw new Error('Invitation conflicts with the assigned owner')
  }
  if (member?.endedAt !== undefined) throw new Error('Membership has ended')
  if (member && wentBack(book, member.id)) throw new Error('This programme went back to its old tool, which pays this partner, so nothing can be accepted here and no invitation was prepared')
  const currentGrant = member && contact(member, offer.email)
  if (currentGrant && currentGrant.role !== offer.role) {
    throw new Error(`Invitation conflicts with the current role. This address is already a ${currentGrant.role} contact here, so invite it as ${currentGrant.role} or use another address`)
  }
  if (applicationId !== undefined) {
    const application = applications.find(entry => entry.id === applicationId)
    if (application?.outcome !== 'approved' || application.partnerId !== offer.partnerId ||
        application.email !== offer.email || application.role !== offer.role || application.termsId !== offer.termsId) {
      throw new Error('Invitation must match the approved application')
    }
  }
  if (resendOf !== undefined) {
    const prior = all.find(entry => entry.id === resendOf)
    if (!prior || prior.partnerId !== offer.partnerId || prior.email !== offer.email ||
        prior.termsId !== offer.termsId || prior.role !== offer.role || prior.applicationId !== applicationId) {
      throw new Error('Resend must match the earlier invitation')
    }
    const status = inviteStatus(book, prior, at)
    if (status !== 'expired' && !(status === 'open' && deliveryHistory(book, prior.id).at(-1)?.status === 'failed')) {
      throw new Error('Resend requires an expired invitation or a recorded failure')
    }
  }
  const track = terms(book, offer.termsId).track
  if (all.some(entry => entry.id !== resendOf && entry.email === offer.email &&
      terms(book, entry.termsId).track === track && inviteStatus(book, entry, at) === 'open')) {
    throw new Error('An invitation is already open for this identity and track')
  }
  const url = new URL('/partner/invitations', ctx.origin)
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Invalid invitation origin')
  url.username = ''
  url.password = ''
  url.searchParams.set('inviteId', id)
  const invitation: Invite = { ...offer, kind: 'invite', expiresAt, url: url.href,
    ...(resendOf === undefined ? {} : { resendOf }),
    ...(applicationId === undefined ? {} : { applicationId }) }
  append(book, invitation)
  return preparedInvite(book, invitation, at)
}

function sourceLookup(book: Book, inviteId: string | undefined, applicationId: string | undefined): Invite | Application {
  if (inviteId !== undefined && applicationId !== undefined) throw new Error('Specify one enrolment source')
  const source = inviteId !== undefined
    ? invitations(book).find(entry => entry.id === inviteId)
    : currentApplications(book).find(entry => entry.id === applicationId)
  if (!source) throw new Error('Enrolment source is unavailable')
  return source
}

function checkRecipient(ctx: Context, source: Offer, actor: string, partnerId: string) {
  if (source.email !== actor || (ctx.partnerId !== undefined && ctx.partnerId !== partnerId)) {
    throw new Error('Enrolment source is unavailable')
  }
}

function partnerView(book: Book, partner: Partner, ctx: Context, actor: string, now: string) {
  const history = records(book).filter(entry => 'partnerId' in entry && entry.partnerId === partner.id)
  const grant = isCompany(ctx) ? undefined : contact(partner, actor)
  if (!isCompany(ctx) && (ctx.partnerId !== partner.id || grant?.role !== ctx.role)) {
    throw new Error('Membership is unavailable')
  }
  const version = terms(book, partner.termsId)
  const versions = new Set([partner.termsId])
  for (const entry of history) {
    if (entry.kind === 'acceptance') versions.add(entry.termsId)
    if (entry.kind === 'import') versions.add(entry.partner.termsId)
    if (entry.kind === 'terms') versions.add(entry.previousTermsId).add(entry.termsId)
  }
  for (const entry of [...book.claims, ...book.lines]) {
    if (entry.partnerId === partner.id) versions.add(entry.termsId)
  }
  const termsHistory = [...versions].map(id => terms(book, id))
  if (!grant) {
    const acceptance = history.filter(entry => entry.kind === 'acceptance')
    const relatedInvites = invitations(book).filter(invite => invite.partnerId === partner.id ||
      acceptance.some(entry => entry.source === 'invite' && entry.sourceId === invite.id))
    return { partner, noContact: noContact(book, partner.id) ?? null, terms: version, termsHistory, ownerEmail: ownerEmail(book, partner.id),
      history: history.filter(entry => entry.kind !== 'invite'),
      invitations: relatedInvites.map(invite => inviteView(book, invite, now)) }
  }
  return {
    partner: { id: partner.id, name: partner.name, termsId: partner.termsId, acceptedAt: partner.acceptedAt,
      endedAt: partner.endedAt ?? null, contact: { email: actor, role: grant.role } },
    terms: version,
    termsHistory,
  }
}

function page<T>(items: T[], limit: number, offset: number) {
  const end = offset + limit
  return { items: items.slice(offset, end), nextOffset: end < items.length ? end : null }
}

const readPartner: Command = (book, input, ctx) => {
  const actor = authenticated(ctx)
  const now = utc(ctx.now, 'now')
  const partnerId = optional(input.partnerId, 'partnerId')
  const inviteId = optional(input.inviteId, 'inviteId')
  const applicationId = optional(input.applicationId, 'applicationId')
  if (inviteId !== undefined || applicationId !== undefined) {
    if (partnerId !== undefined) throw new Error('Specify a membership or enrolment source')
    const source = sourceLookup(book, inviteId, applicationId)
    const accepted = acceptanceFor(book, source.kind, source.id)
    if (!isCompany(ctx)) {
      if (source.email !== actor) throw new Error('Enrolment source is unavailable')
      checkRecipient(ctx, source, actor, accepted?.partnerId ?? eligibility(book, source).id)
    }
    const version = terms(book, source.termsId)
    const status = source.kind === 'invite' ? inviteStatus(book, source, now) :
      accepted ? 'accepted' : source.outcome === 'approved' && eligibility(book, source).blocked ? 'revoked' : source.outcome
    if (isCompany(ctx)) {
      const history = source.kind === 'application'
        ? records(book).filter(entry => entry.kind === 'application' && entry.id === source.id)
        : deliveryHistory(book, source.id)
      return structuredClone({ source: source.kind === 'invite' ? inviteView(book, source, now) : source,
        terms: version, acceptance: accepted ?? null, history })
    }
    // For someone who is a partner already, accepting another version leaves the customers brought so far as they are.
    const present = eligibility(book, source).member?.termsId
    return structuredClone({ id: source.id, name: source.name, terms: version, status,
      keepsPresentCustomers: !accepted && present !== undefined && present !== source.termsId,
      expiresAt: source.kind === 'invite' ? source.expiresAt : null, acceptedAt: accepted?.at ?? null })
  }
  if (partnerId !== undefined || !isCompany(ctx)) {
    const id = partnerId ?? ctx.partnerId
    if (!isCompany(ctx) && id !== ctx.partnerId) throw new Error('Membership is unavailable')
    const partner = book.partners.find(candidate => candidate.id === id)
    if (!partner) throw new Error('Membership is unavailable')
    return structuredClone(partnerView(book, partner, ctx, actor, now))
  }
  const limit = input.limit === undefined ? 50 : input.limit
  const offset = input.offset === undefined ? 0 : input.offset
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 100 ||
      typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0) {
    throw new Error('Invalid membership page')
  }
  const invites = page(invitations(book), limit, offset)
  return structuredClone({
    partners: page(book.partners, limit, offset),
    invitations: { ...invites, items: invites.items.map(invite => inviteView(book, invite, now)) },
    applications: page(currentApplications(book), limit, offset),
  })
}

const recordAcceptance: Command = (book, input, ctx) => {
  if (ctx.role === 'delegate') throw new Error('Named recipient assent required')
  const actor = authenticated(ctx)
  const at = utc(ctx.now, 'now')
  const source = sourceLookup(book, optional(input.inviteId, 'inviteId'), optional(input.applicationId, 'applicationId'))
  const prior = acceptanceFor(book, source.kind, source.id)
  if (source.email !== actor) throw new Error('Enrolment source is unavailable')
  if (required(input.termsId, 'termsId') !== source.termsId) throw new Error('Acceptance must match the displayed terms')
  const evidence = required(input.evidence, 'evidence')
  if (prior) {
    checkRecipient(ctx, source, actor, prior.partnerId)
    if (prior.evidence !== evidence) throw new Error('Acceptance has already been recorded')
    return structuredClone(prior)
  }
  if (source.kind === 'invite') {
    if (inviteStatus(book, source, at) !== 'open') throw new Error('Invitation is no longer open')
  } else if (source.outcome !== 'approved') {
    throw new Error('Application is not approved')
  }
  const { id, member:existing, grant, blocked } = eligibility(book, source)
  checkRecipient(ctx, source, actor, id)
  if (blocked) throw new Error(blocked)
  const acceptance = { kind: 'acceptance' as const, source: source.kind, sourceId: source.id,
    partnerId: id, ownerEmail: ownerEmail(book, id) ?? source.ownerEmail, termsId: source.termsId, actor, at, evidence }
  const newGrant = { email: actor, role: source.role }
  if (!existing) {
    book.partners.push({ id, name: source.name, termsId: source.termsId, acceptedAt: at, evidence, contacts: [newGrant] })
  } else {
    if (!grant) existing.contacts.push(newGrant)
    if (existing.termsId !== source.termsId) Object.assign(existing, { termsId: source.termsId, acceptedAt: at, evidence })
  }
  append(book, acceptance)
  return structuredClone(acceptance)
}

export const commands: Commands = {
  'partner.read': readPartner,
  'partner.invite': invitePartner,
  'partner.set_membership': setMembership,
  'partner.record_acceptance': recordAcceptance,
}
