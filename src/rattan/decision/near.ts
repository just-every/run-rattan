/**
 * Credit needs the customer and offering of a sale written exactly as in the claim.
 * “ALDER LTD.” beside “Alder Ltd” earns nobody anything. This names such claims, so a
 * person can say whether they mean the same customer. It decides nothing.
 */
import type { Book, Claim, Fact } from '../model.ts'

export interface NearClaim { claimId: string; partnerId: string; partnerName: string; customer: string; offering: string }

const company = /(?<=[^ ]) (?:ltd|limited|inc|incorporated|llc|llp|plc|corp|corporation|co|company|gmbh|ag|bv|sa|sarl|srl|ab|oy|as|pty)$/
const known = new WeakMap<Claim | Fact, string>()

function plainName(value: string): string {
  let name = value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[.'’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  while (company.test(name)) name = name.replace(company, '')
  return name
}

function subject(row: Claim | Fact): string {
  let key = known.get(row)
  if (key === undefined) known.set(row, key = JSON.stringify([plainName(row.customer), plainName(row.offering)]))
  return key
}

/** The same customer and offering, also when one of them is written another way. */
export const sameSubject = (a: Claim | Fact, b: Claim | Fact): boolean => subject(a) === subject(b)

/** Claims that differ from this sale only in how the customer or offering is written. None when a claim fits as written. */
export function nearClaims(book: Book, sale: Fact): NearClaim[] {
  if (!plainName(sale.customer) || book.claims.some(claim => claim.customer === sale.customer && claim.offering === sale.offering)) return []
  return book.claims.filter(claim => sameSubject(claim, sale)).map(({ id, partnerId, customer, offering }) => ({
    claimId: id, partnerId, partnerName: book.partners.find(partner => partner.id === partnerId)?.name ?? partnerId, customer, offering }))
}

export const nearNext = 'These claims write the customer or offering another way, so this sale earns nobody anything. If it is the same customer, withdraw the sale with source.reconcile data.corrections at 0 cents and record it under a new id, written as in the claim. Then run claim.resolve for it. If it is another customer, no action is needed.'
