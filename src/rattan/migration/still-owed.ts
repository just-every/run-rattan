/** What the old tool should show as unpaid for each partner once everything in sinceCutover is entered there. */
import type { Book, Line } from '../model.ts'
import { receiptTotal, sum } from '../payout/ledger.ts'
import { paidThere } from '../payout/outside.ts'

type Left = { partnerId: string; dueCents: number; pendingCents: number }

// leftThereCents never came here. Only a payment recorded with payout.prepare and paid takes from it.
export function stillOwed(book: Book, lines: Line[], partners: Set<string>, left: Left[], until: string) {
  const live = new Map(book.batches.filter(batch => batch.mode === 'live').map(batch => [batch.id, batch.partnerId]))
  const stayed = new Map(left.map(row => [row.partnerId, sum([row.dueCents, row.pendingCents])]))
  return [...partners].map(partnerId => {
    const earned = sum(lines.filter(line => line.partnerId === partnerId && line.mode === 'live' && line.occurredAt < until).map(line => line.cents))
    const paid = receiptTotal(book.receipts.filter(receipt => live.get(receipt.batchId) === partnerId))
    const paidOutside = sum(book.batches.filter(batch => batch.partnerId === partnerId).map(paidThere))
    return { partnerId, owedCents: sum([earned, -paid]), leftThereCents: (stayed.get(partnerId) ?? 0) - paidOutside }
  }).filter(row => row.owedCents !== 0 || row.leftThereCents !== 0)
}
