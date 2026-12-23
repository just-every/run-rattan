/**
 * A partner who leaves goes on earning on the customers it brought, as its terms say, unless the
 * company chose otherwise. With laterPayments "none", payments made from the last day on earn it
 * nothing. What was posted to it when the choice was recorded stays owed, so that choice names those payments.
 */
import { wentBack } from '../migration/went-back.ts'
import type { Book, Data, Partner } from '../model.ts'
import { append, records, required } from './records.ts'
import type { End } from './records.ts'

const time = (value: string) => Date.parse(value)
export const laterPayments = ['earn', 'none'] as const

/** The choice in force. A company can make it with the ending or afterwards, and the last one counts. */
export function endingChoice(book: Book, partnerId: string): End | undefined {
  return records(book).filter((entry): entry is End =>
    entry.kind === 'end' && entry.partnerId === partnerId && entry.laterPayments !== undefined).at(-1)
}

export function earnsNothing(choice: End | undefined, sale: { id: string; occurredAt: string }): boolean {
  return choice?.laterPayments === 'none' && time(sale.occurredAt) >= time(choice.endedAt) && !choice.saleIds?.includes(sale.id)
}

/** Payments since the last day that were already posted to this partner. */
export function postedSince(book: Book, partnerId: string, endedAt: string): string[] {
  const since = new Set(book.facts.filter(fact => fact.kind === 'sale' && time(fact.occurredAt) >= time(endedAt)).map(fact => fact.id))
  return [...new Set(book.lines.filter(line => line.partnerId === partnerId && since.has(line.saleId)).map(line => line.saleId))]
}

export function endMembership(book: Book, partner: Partner, input: Data, end: string, actor: string, at: string): Partner {
  const allowed = ['id', 'endedAt', 'evidence', 'laterPayments']
  if (Object.keys(input).some(key => !allowed.includes(key))) {
    throw new Error('To end a membership send only id, endedAt, evidence and, if you choose, laterPayments. Leave out name, contacts and ownerEmail')
  }
  const evidence = required(input.evidence, 'evidence')
  const chosen = laterPayments.find(choice => choice === input.laterPayments)
  if (input.laterPayments !== undefined && !chosen) throw new Error('laterPayments must be "earn" or "none"')
  if (chosen && wentBack(book, partner.id)) throw new Error('The old tool pays this partner, so set what later payments earn it there. Leave out laterPayments')
  if (partner.endedAt !== undefined) {
    if (time(partner.endedAt) !== time(end)) throw new Error(`Membership has already ended, on ${partner.endedAt}. To choose what later payments earn, send that same endedAt with laterPayments`)
    if (chosen === undefined || chosen === (endingChoice(book, partner.id)?.laterPayments ?? 'earn')) return structuredClone(partner)
  }
  const saleIds = chosen === 'none' ? postedSince(book, partner.id, end) : []
  append(book, { kind: 'end', partnerId: partner.id, endedAt: end, actor, at, evidence,
    ...(chosen && { laterPayments: chosen }), ...(saleIds.length ? { saleIds } : {}) })
  partner.endedAt ??= end
  return structuredClone(partner)
}
