/**
 * A partner who moves to another level keeps the membership and every customer.
 * Each payment from the agreed date on earns the new rate, and earlier payments
 * keep the rate they had. A customer's first payment still fixes how long that
 * customer earns.
 */
import type { Book, Claim, Data, Partner, Terms } from '../model.ts'
import { append, records, required, terms, utc } from './records.ts'
import type { TermsChange } from './records.ts'

const time = (value: string) => Date.parse(value)

export function termsChanges(book: Book, partnerId: string): TermsChange[] {
  return records(book).filter((entry): entry is TermsChange => entry.kind === 'terms' && entry.partnerId === partnerId)
}

interface Agreed { termsId: string; at: string; from: number }

/** Every version this membership had, in the order recorded. One accepted before it takes effect leaves the version before it in force until then. */
function agreements(book: Book, partner: Partner): Agreed[] {
  const agreed: Agreed[] = []
  const add = (termsId: string, at: string) => agreed.push({ termsId, at, from: Math.max(time(at), time(book.terms.find(row => row.id === termsId)?.effectiveAt ?? at)) })
  for (const entry of records(book)) {
    if (!('partnerId' in entry) || entry.partnerId !== partner.id) continue
    if (entry.kind === 'import') add(entry.partner.termsId, entry.partner.acceptedAt)
    // A second contact who accepts the version already in place changes nothing.
    if (entry.kind === 'acceptance' && entry.termsId !== agreed.at(-1)?.termsId) add(entry.termsId, entry.at)
    if (entry.kind === 'terms') {
      // A moved partner's record names the level it had at the cutoff, so its changes say what came before.
      add(entry.previousTermsId, agreed.pop()?.at ?? partner.acceptedAt)
      add(entry.termsId, entry.changedAt)
    }
  }
  if (!agreed.length) add(partner.termsId, partner.acceptedAt)
  return agreed
}

/** The terms a membership had at one instant. */
export function termsInForce(book: Book, partner: Partner, at: string): string {
  const agreed = agreements(book, partner)
  return (agreed.filter(row => row.from <= time(at)).at(-1) ?? agreed[0]!).termsId
}

/** Versions the partner accepted after the first one. Only customers brought from that day on earn under them. */
export function acceptedLater(book: Book, partner: Partner) {
  const changes = termsChanges(book, partner.id), agreed = agreements(book, partner)
  return agreed.flatMap(({ termsId, at, from }, i) => i === 0 || changes.some(change => change.termsId === termsId && change.changedAt === at) ? []
    : [{ previousTermsId: agreed[i - 1]!.termsId, termsId, from: new Date(from).toISOString() }])
}

/** When the partner joined. Accepting another version later keeps that day. */
export const joinedAt = (book: Book, partner: Partner): string => agreements(book, partner)[0]!.at

/** The terms a customer was introduced under. A change recorded later than it applied names the customers introduced in between. */
export function claimTermsId(changes: TermsChange[], claim: Claim): string {
  return changes.filter(change => change.claimIds?.includes(claim.id)).at(-1)?.termsId ?? claim.termsId
}

/** The terms that set the rate for a payment on this claim. A customer from another agreement keeps that agreement's terms. */
export function rateTermsId(changes: TermsChange[], claim: Claim, paidAt: string, versions: Map<string, Terms | null>): string {
  const own = claimTermsId(changes, claim), from = versions.get(own)
  return changes.filter(change => {
    const to = versions.get(change.termsId)
    return time(change.changedAt) > time(claim.occurredAt) && time(change.changedAt) <= time(paidAt)
      && !(from && to && differentKind(from, to))
  }).at(-1)?.termsId ?? own
}

/** A link or code shared under earlier terms goes on under the ones the partner has when it is used. Terms for something else keep their own links. */
export function linkTermsId(book: Book, partner: Partner, termsId: string, usedAt: string): string {
  if (!agreements(book, partner).some(row => row.termsId === termsId)) return termsId
  const own = book.terms.find(row => row.id === termsId), inForce = book.terms.find(row => row.id === termsInForce(book, partner, usedAt))
  return own && inForce && own.track === inForce.track && own.offering === inForce.offering ? inForce.id : termsId
}

/** Whether a link or code claim names terms its partner no longer had when the link or code was used. */
export function replacedTerms(book: Book, claim: Claim): boolean {
  const partner = book.partners.find(row => row.id === claim.partnerId), own = claimTermsId(termsChanges(book, claim.partnerId), claim)
  return partner !== undefined && linkTermsId(book, partner, own, claim.occurredAt) !== own
}

/** Levels differ in what they pay. Another product, track or a fixed bounty needs its own agreement. */
function differentKind(from: Terms, to: Terms): string | undefined {
  if (from.track !== to.track || from.offering !== to.offering) return 'both terms need the same track and offering'
  if (!from.rateBps || !to.rateBps) return 'both terms need a percentage'
  return undefined
}

export function levelProblem(from: Terms, to: Terms, changedAt: string): string | undefined {
  if (from.id === to.id) return 'the terms are the same'
  const different = differentKind(from, to)
  if (different) return different
  if (time(to.effectiveAt) > time(changedAt)) return 'the new terms were not effective on that date'
  return undefined
}

export function changeTerms(book: Book, partner: Partner, input: Data, actor: string, at: string): Partner {
  const allowed = ['id', 'termsId', 'changedAt', 'evidence']
  if (Object.keys(input).some(key => !allowed.includes(key))) {
    throw new Error('A change of level takes only id, termsId, changedAt and evidence')
  }
  const termsId = required(input.termsId, 'termsId')
  const changedAt = utc(input.changedAt, 'changedAt')
  const evidence = required(input.evidence, 'evidence')
  const changes = termsChanges(book, partner.id)
  const same = changes.find(change => time(change.changedAt) === time(changedAt))
  if (same) {
    if (same.termsId !== termsId || same.evidence !== evidence) throw new Error('Another change of level is recorded for that date')
    return structuredClone(partner)
  }
  if (partner.endedAt !== undefined) throw new Error('Membership has ended')
  if (time(changedAt) > time(at)) throw new Error('changedAt is in the future. Record the change once it applies')
  if (time(changedAt) <= time(partner.acceptedAt) || changes.some(change => time(change.changedAt) > time(changedAt))) {
    throw new Error('changedAt must be after the partner joined and after the last change of level')
  }
  const problem = levelProblem(terms(book, partner.termsId), terms(book, termsId), changedAt)
  if (problem) throw new Error(`This is not a change of level: ${problem}`)
  // Introduced since the change and recorded before it, so still under the level the partner had left.
  const claimIds = book.claims.filter(claim => claim.partnerId === partner.id && time(claim.occurredAt) >= time(changedAt)
    && claimTermsId(changes, claim) === partner.termsId).map(claim => claim.id)
  append(book, { kind: 'terms', partnerId: partner.id, previousTermsId: partner.termsId, termsId, changedAt, evidence, actor, at,
    ...(claimIds.length ? { claimIds } : {}) })
  partner.termsId = termsId
  return structuredClone(partner)
}
