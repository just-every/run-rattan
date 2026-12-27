/**
 * Sales about to be credited or paid that another partner claims as well. The terms
 * have picked one partner. This names the others and why each one did not earn, so
 * a person can look before money leaves. It is information and stops nothing.
 */
import { assess } from '../commission/calculation.ts'
import type { Book, Claim, Fact } from '../model.ts'
import { evaluate } from './index.ts'
import { candidateOutcome } from './policy.ts'

export interface Rival {
  partnerId: string; partnerName: string; claimId: string; kind: string; occurredAt: string
  /** The partner entered it itself, later than the date it gives. It counts from here. */
  enteredAt?: string
  reason: string; disputedAt?: string
}
/** One customer and offering, however many of its payments are in the same payout. */
export interface Contested {
  customer: string; offering: string; saleIds: string[]
  partnerId: string; partnerName: string; alsoClaimedBy: Rival[]
}

const subject = (row: Claim | Fact) => JSON.stringify([row.customer, row.offering])

// A ruling made after the partner objected has answered the objection.
function openDispute(book: Book, claim: Claim, saleIds: string[]): string | undefined {
  const about = (book.extra['decision.disputes'] ?? []).filter(row => row.claimId === claim.id && saleIds.includes(String(row.saleId)))
  return about.filter(row => !(book.extra.decision ?? []).some(ruling => ruling.saleId === row.saleId
    && String(ruling.occurredAt) > String(row.occurredAt))).map(row => String(row.occurredAt)).sort().at(-1)
}

// Commission entries name the claim. Statement rows only name the partner.
type CreditLine = { saleId: string; partnerId: string; cents: number; claimId?: string }

/** The key stays away when no other partner claims anything, so an answer carries it only when there is something to look at. */
export function contested(book: Book, lines: CreditLine[]): { alsoClaimed?: Contested[] } {
  const rows = claimedTwice(book, lines.filter(line => line.cents > 0))
  return rows.length ? { alsoClaimed: rows } : {}
}

function claimedTwice(book: Book, lines: CreditLine[]): Contested[] {
  if (!lines.length) return []
  const claimants = new Map<string, Set<string>>()
  for (const claim of book.claims) {
    const key = subject(claim)
    claimants.set(key, (claimants.get(key) ?? new Set()).add(claim.partnerId))
  }
  if (![...claimants.values()].some(ids => ids.size > 1)) return []
  const name = (id: string) => book.partners.find(partner => partner.id === id)?.name ?? id
  // A positive entry can undo a refund. Check each sale's recorded entitlement
  // before grouping, including whether it still earns as a renewal.
  const { sales } = assess(book), seen = new Set<string>(), found = new Map<Fact, Contested>()
  for (const { saleId, partnerId, claimId } of lines) {
    if (seen.has(saleId)) continue
    const credit = sales.get(saleId)
    if (!credit?.effects?.length || credit.claim?.partnerId !== partnerId) continue
    if (claimId !== undefined && credit.claim.id !== claimId) continue
    seen.add(saleId)
    const { firstSale } = credit
    if ((claimants.get(subject(firstSale))?.size ?? 0) < 2) continue
    const row = found.get(firstSale)
    if (row) row.saleIds.push(saleId)
    else found.set(firstSale, { customer: firstSale.customer, offering: firstSale.offering, saleIds: [saleId], partnerId, partnerName: name(partnerId), alsoClaimedBy: [] })
  }
  for (const [firstSale, row] of found) {
    const { decision, candidates, correction } = evaluate(book, firstSale)
    for (const candidate of candidates) {
      const { claim, check } = candidate
      if (claim.partnerId === row.partnerId) continue
      const disputedAt = openDispute(book, claim, row.saleIds)
      if (check.status !== 'eligible' && !disputedAt) continue
      const { outcome, partnerReason, reason } = candidateOutcome(candidate, decision, candidates, !!correction)
      row.alsoClaimedBy.push({ partnerId: claim.partnerId, partnerName: name(claim.partnerId), claimId: claim.id, kind: claim.kind, occurredAt: claim.occurredAt,
        ...(candidate.countsFrom && { enteredAt: candidate.countsFrom }),
        reason: outcome === 'credited' ? 'With the evidence on file now, the terms would credit this claim. Read claim.explain for the sale before you pay.'
          : partnerReason ?? reason,
        ...(disputedAt && { disputedAt }) })
    }
  }
  return [...found.values()].filter(row => row.alsoClaimedBy.length)
}
