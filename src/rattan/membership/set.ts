import type { Book, Command, Data, Partner } from '../model.ts'
import {
  append, contact, currentApplications, email, memberForEmail, memberForOffer,
  optional, companyActor, ownerEmail, records, required, role, terms, utc,
} from './records.ts'
import type { Application, Offer } from './records.ts'
import { changeTerms } from './levels.ts'

export function offerInput(input: Data, id: string, actor: string, at: string): Offer {
  const partnerId = required(input.partnerId, 'partnerId')
  return {
    id, partnerId, requestedPartnerId: partnerId, actor, at,
    name: required(input.name, 'name'),
    termsId: required(input.termsId, 'termsId'),
    email: email(input.email),
    role: role(input.role),
    ownerEmail: input.ownerEmail === undefined ? actor : email(input.ownerEmail),
  }
}

export function sameOffer(left: Offer, right: Offer): boolean {
  return left.requestedPartnerId === right.requestedPartnerId &&
    left.name === right.name && left.email === right.email && left.role === right.role &&
    left.termsId === right.termsId && left.ownerEmail === right.ownerEmail
}

export function routeOffer(book: Book, offer: Offer, applications: Application[]): Partner | undefined {
  const member = memberForOffer(book, offer)
  const track = terms(book, offer.termsId).track
  const application = applications.find(entry =>
    entry.outcome === 'approved' && entry.email === offer.email &&
    terms(book, entry.termsId).track === track)
  if (application && member && member.id !== application.partnerId) {
    throw new Error('The application conflicts with the requested membership')
  }
  offer.partnerId = member?.id ?? application?.partnerId ?? offer.partnerId
  offer.ownerEmail = ownerEmail(book, offer.partnerId) ?? application?.ownerEmail ?? offer.ownerEmail
  return member
}

function setApplication(book: Book, input: Data, actor: string, at: string) {
  const id = required(input.applicationId, 'applicationId')
  const applications = currentApplications(book)
  const previous = applications.find(entry => entry.id === id)
  const offer = offerInput(input, id, actor, at)
  if (previous && input.ownerEmail === undefined) offer.ownerEmail = previous.ownerEmail
  const formId = required(input.formId, 'formId')
  const outcome = input.outcome
  const evidence = required(input.evidence, 'evidence')
  const identityEvidence = optional(input.identityEvidence, 'identityEvidence')
  if (outcome !== 'pending' && outcome !== 'approved' && outcome !== 'declined') {
    throw new Error('Invalid application outcome')
  }
  if (outcome === 'approved' && !identityEvidence) {
    throw new Error('Approval requires verified identity evidence')
  }
  if (previous) {
    if (!sameOffer(previous, offer) || previous.formId !== formId) {
      throw new Error('The application identity and offered terms are fixed')
    }
    if (previous.outcome === outcome && previous.evidence === evidence &&
        previous.identityEvidence === identityEvidence) return structuredClone(previous)
    if (previous.outcome === 'declined' || (previous.outcome === 'approved' && outcome === 'pending')) {
      throw new Error('Invalid application transition')
    }
  }
  const requestedOwner = offer.ownerEmail
  routeOffer(book, offer, applications)
  if (input.ownerEmail !== undefined && offer.ownerEmail !== requestedOwner) {
    throw new Error('Application conflicts with the assigned owner')
  }
  const application: Application = { ...offer, kind: 'application', formId, outcome, evidence }
  if (identityEvidence !== undefined) application.identityEvidence = identityEvidence
  append(book, application)
  return structuredClone(application)
}

function contacts(value: unknown): Partner['contacts'] {
  if (!Array.isArray(value) || value.length === 0) throw new Error('Contacts are required')
  const seen = new Set<string>()
  return Array.from(value, (item: unknown) => {
    if (typeof item !== 'object' || item === null) throw new Error('Invalid contact')
    const data = item as Data
    const address = email(data.email)
    if (seen.has(address)) throw new Error('Duplicate contact email')
    seen.add(address)
    return { email: address, role: role(data.role) }
  })
}

function sameContacts(left: Partner['contacts'], right: Partner['contacts']): boolean {
  return left.length === right.length && right.every(grant =>
    left.some(current => email(current.email) === email(grant.email) && current.role === grant.role))
}

function checkContacts(book: Book, partner: Partner): void {
  const track = terms(book, partner.termsId).track
  const approvals = currentApplications(book).filter(entry =>
    entry.outcome === 'approved' && terms(book, entry.termsId).track === track)
  for (const grant of partner.contacts) {
    const address = email(grant.email)
    const existing = memberForEmail(book, track, address)
    const application = approvals.find(entry => entry.email === address)
    if ((existing && existing.id !== partner.id) || (application && application.partnerId !== partner.id)) {
      throw new Error('Email already belongs to another membership for this track')
    }
  }
}

function endedAt(input: Data, acceptedAt: string, now: string): string {
  const end = utc(input.endedAt, 'endedAt')
  if (Date.parse(end) < Date.parse(acceptedAt) || Date.parse(end) > Date.parse(now)) {
    throw new Error('End date must fall between acceptance and the current time')
  }
  return end
}

function importMembership(book: Book, input: Data, id: string, actor: string, at: string) {
  const partner: Partner = {
    id,
    name: required(input.name, 'name'),
    termsId: required(input.termsId, 'termsId'),
    acceptedAt: utc(input.acceptedAt, 'acceptedAt'),
    evidence: required(input.evidence, 'evidence'),
    contacts: contacts(input.contacts),
  }
  if (Date.parse(partner.acceptedAt) > Date.parse(at)) throw new Error('Acceptance is in the future')
  if (input.endedAt !== undefined) partner.endedAt = endedAt(input, partner.acceptedAt, at)
  const acceptedBy = input.acceptedBy === undefined ? undefined : email(input.acceptedBy)
  const existing = book.partners.find(entry => entry.id === id)
  const imported = records(book).find(entry => entry.kind === 'import' && entry.partnerId === id)
  const prior = imported?.kind === 'import' ? imported : undefined
  const previous = prior?.partner ?? existing
  const assigned = input.ownerEmail === undefined
    ? prior?.ownerEmail ?? ownerEmail(book, id) ?? actor
    : email(input.ownerEmail)

  if (existing && previous) {
    if (previous.name !== partner.name || previous.termsId !== partner.termsId ||
        Date.parse(previous.acceptedAt) !== Date.parse(partner.acceptedAt) ||
        previous.evidence !== partner.evidence ||
        Date.parse(previous.endedAt ?? previous.acceptedAt) !== Date.parse(partner.endedAt ?? partner.acceptedAt) ||
        (previous.endedAt === undefined) !== (partner.endedAt === undefined) ||
        !sameContacts(previous.contacts, partner.contacts) ||
        (prior && (prior.ownerEmail !== assigned || prior.acceptedBy !== acceptedBy))) {
      throw new Error('Historical import conflicts with the existing membership')
    }
    if (prior || records(book).some(entry => entry.kind === 'acceptance' && entry.partnerId === id)) {
      return structuredClone(existing)
    }
  }
  checkContacts(book, partner)
  append(book, { kind: 'import', partnerId: id, partner: structuredClone(partner), ownerEmail: assigned,
    ...(acceptedBy === undefined ? {} : { acceptedBy }), actor, at })
  if (!existing) book.partners.push(partner)
  return structuredClone(existing ?? partner)
}

export const setMembership: Command = (book, input, ctx) => {
  const actor = companyActor(ctx)
  const at = utc(ctx.now, 'now')
  if (input.applicationId !== undefined) return setApplication(book, input, actor, at)
  const id = required(input.id, 'id')
  const partner = book.partners.find(entry => entry.id === id)
  if (input.termsId !== undefined && input.changedAt === undefined) return importMembership(book, input, id, actor, at)
  if (!partner) throw new Error('Unknown membership')
  if (input.changedAt !== undefined) return changeTerms(book, partner, input, actor, at)
  const evidence = required(input.evidence, 'evidence')
  if (input.endedAt !== undefined) {
    if (input.contacts !== undefined || input.ownerEmail !== undefined || input.name !== undefined) {
      throw new Error('To end a membership send only id, endedAt and evidence. Leave out name, contacts and ownerEmail')
    }
    const end = endedAt(input, partner.acceptedAt, at)
    if (partner.endedAt !== undefined) {
      if (Date.parse(partner.endedAt) !== Date.parse(end)) throw new Error('Membership has already ended')
      return structuredClone(partner)
    }
    append(book, { kind: 'end', partnerId: id, endedAt: end, actor, at, evidence })
    partner.endedAt = end
    return structuredClone(partner)
  }
  const previousOwner = ownerEmail(book, id)
  const nextOwner = input.ownerEmail === undefined ? previousOwner : email(input.ownerEmail)
  const next = {
    ...partner,
    name: input.name === undefined ? partner.name : required(input.name, 'name'),
    contacts: input.contacts === undefined ? partner.contacts : contacts(input.contacts),
  }
  if (next.name === partner.name && sameContacts(partner.contacts, next.contacts) &&
      nextOwner === previousOwner) return structuredClone(partner)
  checkContacts(book, next)
  append(book, {
    kind: 'access', partnerId: id, ownerEmail: nextOwner, actor, at, evidence,
    previous: { name: partner.name, contacts: structuredClone(partner.contacts), ownerEmail: previousOwner },
    current: { name: next.name, contacts: structuredClone(next.contacts) },
  })
  partner.name = next.name
  partner.contacts = next.contacts
  return structuredClone(partner)
}
