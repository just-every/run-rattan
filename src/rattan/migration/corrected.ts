/** Payments the old tool already had whose credit or commission came out differently here since. */
import type { Book, Fact } from '../model.ts'
import { byId } from './rows.ts'

interface Now {
  creditOf: Map<string, string | undefined>
  earned: Map<string, number>
  named: (partnerId: string) => { partnerId: string; partnerName: string }
}

/** The move rules on every payment it brings and posts its commission first, so the first ruling and entry are the old tool's own. */
export function corrected(book: Book, moved: (fact: Fact) => boolean, { creditOf, earned, named }: Now) {
  const claims = byId(book.claims), ruled = new Map<unknown, unknown>(), posted = new Map<string, { claimId: string; cents: number }>()
  for (const { saleId, claimId } of book.extra.decision ?? []) if (!ruled.has(saleId)) ruled.set(saleId, claimId)
  for (const line of book.lines) if (!posted.has(line.factId)) posted.set(line.factId, line)
  return book.facts.filter(fact => fact.mode === 'live' && moved(fact)).flatMap(({ id, saleId, kind, customer, cents, occurredAt }) => {
    const claimId = ruled.get(saleId) as string | null | undefined, first = posted.get(id)
    const previous = claims.get(claimId ?? '')?.partnerId ?? null, now = creditOf.get(saleId) ?? null
    const previousCommissionCents = first && first.claimId === claimId ? first.cents : 0, commissionCents = earned.get(id) ?? 0
    if (previous === now && previousCommissionCents === commissionCents) return []
    const was = previous === null ? null : named(previous)
    return [{ id, saleId, kind, customer, cents, occurredAt, previousPartnerId: previous, ...(was && { previousPartnerName: was.partnerName }), previousCommissionCents,
      ...(now === null ? { partnerId: now } : named(now)), commissionCents }]
  })
}
