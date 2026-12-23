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

/** The terms a membership had at one instant. Later acceptance of other terms starts a new history. */
export function termsInForce(book: Book, partner: Partner, at: string): string {
  const changes = termsChanges(book, partner.id).filter(change => time(change.changedAt) > time(partner.acceptedAt))
  return changes.filter(change => time(change.changedAt) <= time(at)).at(-1)?.termsId
    ?? changes[0]?.previousTermsId ?? partner.termsId
}

/** The terms that set the rate for a payment on this claim. */
export function rateTermsId(changes: TermsChange[], claim: Claim, paidAt: string): string {
  return changes.filter(change => time(change.changedAt) > time(claim.occurredAt) && time(change.changedAt) <= time(paidAt))
    .at(-1)?.termsId ?? claim.termsId
}

/** A link or code shared before a change of level goes on under the partner's level when it was used. */
export function linkTermsId(book: Book, partner: Partner, termsId: string, usedAt: string): string {
  const levels = termsChanges(book, partner.id).flatMap(change => [change.previousTermsId, change.termsId])
  return levels.includes(termsId) ? termsInForce(book, partner, usedAt) : termsId
}

/** Levels differ in what they pay. Another product, track or a fixed bounty needs its own agreement. */
export function levelProblem(from: Terms, to: Terms, changedAt: string): string | undefined {
  if (from.id === to.id) return 'the terms are the same'
  if (from.track !== to.track || from.offering !== to.offering) return 'both terms need the same track and offering'
  if (!from.rateBps || !to.rateBps) return 'both terms need a percentage'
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
  append(book, { kind: 'terms', partnerId: partner.id, previousTermsId: partner.termsId, termsId, changedAt, evidence, actor, at })
  partner.termsId = termsId
  return structuredClone(partner)
}
