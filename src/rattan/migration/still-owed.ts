/** What the old tool should show as unpaid for each partner once everything in sinceCutover is entered there. */
import type { Book, Line } from '../model.ts'
import { receiptTotal, sum } from '../payout/ledger.ts'

type Left = { partnerId: string; dueCents: number; pendingCents: number }

// leftThereCents never came here, so no receipt here can show that the company paid it by hand.
export function stillOwed(book: Book, lines: Line[], partners: Set<string>, left: Left[], until: string) {
  const live = new Map(book.batches.filter(batch => batch.mode === 'live').map(batch => [batch.id, batch.partnerId]))
  const stayed = new Map(left.map(row => [row.partnerId, sum([row.dueCents, row.pendingCents])]))
  return [...partners].map(partnerId => {
    const earned = sum(lines.filter(line => line.partnerId === partnerId && line.mode === 'live' && line.occurredAt < until).map(line => line.cents))
    const paid = receiptTotal(book.receipts.filter(receipt => live.get(receipt.batchId) === partnerId))
    return { partnerId, owedCents: sum([earned, -paid]), leftThereCents: stayed.get(partnerId) ?? 0 }
  }).filter(row => row.owedCents !== 0 || row.leftThereCents !== 0)
}
