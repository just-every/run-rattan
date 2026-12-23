/**
 * Payments a statement leaves out because nobody decided who earns them. Such a payment has no commission yet,
 * so no withheld row stands for it. This names the ones that point to the partner. It decides nothing.
 */
import type { Issue } from '../commission/calculation.ts'
import { earnsNothing, endingChoice } from '../membership/ending.ts'
import type { Book, Fact } from '../model.ts'

export interface Undecided { saleId: string; customer: string; cents: number; occurredAt: string; reason: string }

export function undecidedFor(book: Book, issues: Issue[], partnerId: string, mode: Fact['mode'], cutoff: string): { undecided?: Undecided[] } {
  const subject = (row: { customer: string; offering: string }) => JSON.stringify([row.customer, row.offering])
  const claimed = new Set(book.claims.filter(claim => claim.partnerId === partnerId).map(subject))
  const links = (book.extra.tracking ?? []).filter(link => link.partnerId === partnerId)
  const own = new Set(links.flatMap(link => [link.id, link.code]).filter(Boolean))
  const shown = new Set((book.extra['tracking.checkouts'] ?? []).filter(row => own.has(row.linkId) || own.has(row.code)).map(row => row.saleId))
  const sales = new Map(book.facts.filter(fact => fact.kind === 'sale' && fact.mode === mode && Date.parse(fact.occurredAt) <= Date.parse(cutoff) &&
    (claimed.has(subject(fact)) || shown.has(fact.id))).map(fact => [fact.id, fact]))
  // Once a partner left, only customers who paid before can still earn for it, and none when the company chose so.
  const ended = Date.parse(book.partners.find(row => row.id === partnerId)?.endedAt ?? '') || Infinity, choice = endingChoice(book, partnerId)
  const customers = new Set(book.facts.filter(fact => fact.kind === 'sale' && fact.mode === mode && fact.cents > 0 && Date.parse(fact.occurredAt) < ended).map(subject))
  const rows = new Map<string, Undecided>()
  for (const { saleId, factId, reason } of issues) {
    const sale = sales.get(saleId)
    // A refund or dispute that does not fit is a question about its own record. Who earns the sale is settled.
    if (!sale || factId !== undefined && factId !== saleId) continue
    if (Date.parse(sale.occurredAt) >= ended && !customers.has(subject(sale)) || earnsNothing(choice, sale)) continue
    if (!rows.has(saleId)) rows.set(saleId, { saleId, customer: sale.customer, cents: sale.cents, occurredAt: sale.occurredAt, reason })
  }
  return rows.size ? { undecided: [...rows.values()] } : {}
}
