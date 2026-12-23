/**
 * Sales about to be credited or paid that another partner claims as well. The terms
 * have picked one partner. This names the others and why each one did not earn, so
 * a person can look before money leaves. It is information and stops nothing.
 */
import type { Book, Claim, Fact } from '../model.ts'
import { evaluate } from './index.ts'
import { candidateOutcome, findSale } from './policy.ts'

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

/** The key stays away when no other partner claims anything, so an answer carries it only when there is something to look at. */
export function contested(book: Book, lines: { saleId: string; partnerId: string; cents: number }[]): { alsoClaimed?: Contested[] } {
  const rows = claimedTwice(book, lines.filter(line => line.cents > 0))
  return rows.length ? { alsoClaimed: rows } : {}
}

function claimedTwice(book: Book, lines: { saleId: string; partnerId: string }[]): Contested[] {
  const claimants = new Map<string, Set<string>>(), found = new Map<string, Contested>()
  for (const claim of book.claims) {
    const key = subject(claim)
    claimants.set(key, (claimants.get(key) ?? new Set()).add(claim.partnerId))
  }
  const name = (id: string) => book.partners.find(partner => partner.id === id)?.name ?? id
  const sales = new Map(lines.map(line => [JSON.stringify([line.saleId, line.partnerId]), line]))
  for (const { saleId, partnerId } of sales.values()) {
    const sale = findSale(book, saleId)
    if (!sale || ![...claimants.get(subject(sale)) ?? []].some(id => id !== partnerId)) continue
    const key = JSON.stringify([subject(sale), sale.mode, partnerId]), row = found.get(key)
    if (row) row.saleIds.push(saleId)
    else found.set(key, { customer: sale.customer, offering: sale.offering, saleIds: [saleId], partnerId, partnerName: name(partnerId), alsoClaimedBy: [] })
  }
  for (const row of found.values()) {
    const { decision, candidates, correction } = evaluate(book, findSale(book, row.saleIds[0])!)
    const winner = candidates.find(({ claim }) => claim.id === decision.claimId)?.claim.partnerId
    for (const candidate of candidates) {
      const { claim, check } = candidate
      if (claim.partnerId === row.partnerId) continue
      const disputedAt = openDispute(book, claim, row.saleIds)
      if (check.status !== 'eligible' && !disputedAt) continue
      const outcome = candidateOutcome(candidate, decision, candidates, !!correction)
      row.alsoClaimedBy.push({ partnerId: claim.partnerId, partnerName: name(claim.partnerId), claimId: claim.id, kind: claim.kind, occurredAt: claim.occurredAt,
        ...(candidate.countsFrom && { enteredAt: candidate.countsFrom }),
        reason: winner === claim.partnerId ? 'With the evidence on file now, the terms credit this claim. Read claim.explain for the sale before you pay.'
          : outcome.partnerReason ?? outcome.reason,
        ...(disputedAt && { disputedAt }) })
    }
  }
  return [...found.values()].filter(row => row.alsoClaimedBy.length)
}
