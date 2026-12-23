/**
 * Money that already left, such as a last bank transfer to a partner who has gone.
 * The minimum and the waiting time say when to pay. They cannot undo a payment, so a
 * batch that records one covers commission they would still hold back.
 */
import type { Batch, Book, PaidOutside } from '../model.ts'
import { cents, sum, utc } from './ledger.ts'

export function paidOutside(value: unknown): PaidOutside | undefined {
  if (value === undefined) return
  const row = value as Record<string, unknown>
  if (!row || typeof row !== 'object' || Object.keys(row).some(key => !['cents', 'evidence', 'occurredAt'].includes(key))) {
    throw new Error('paid takes cents, evidence (the bank’s reference) and occurredAt (UTC, when the money left)')
  }
  const amount = cents(row.cents, 'paid.cents'), { evidence } = row
  if (amount <= 0) throw new Error('paid.cents must be the money that left, above zero')
  if (typeof evidence !== 'string' || !evidence.trim()) throw new Error('paid.evidence must be the bank’s reference')
  return { cents: amount, evidence, occurredAt: utc(row.occurredAt, 'paid.occurredAt') }
}

/** What such a payment covered of a balance that never moved here from the old tool. The balance here comes first. */
export const paidThere = ({ paidOutside: paid, cents: here }: Batch) => paid ? Math.max(0, paid.cents - here) : 0

/** What is still open at the old tool for a partner. A move names it in owedAtSource and nothing here ever pays it. */
export function openThere(book: Book, partnerId: string): number {
  const left = (book.extra.migration ?? []).flatMap(stage => stage.rollback ? []
    : (stage.carried as { owedAtSource?: { partnerId: string; dueCents: number; pendingCents: number }[] } | undefined)?.owedAtSource ?? [])
  return sum([...left.filter(row => row.partnerId === partnerId).map(row => row.dueCents + row.pendingCents),
    ...book.batches.filter(batch => batch.partnerId === partnerId).map(batch => -paidThere(batch))])
}

export const usd = (amount: number) => `USD ${(amount / 100).toFixed(2)}`

/** One transfer counts once, and never for more than the partner is owed. */
export function checkPaid(book: Book, partnerId: string, paid: PaidOutside, here: number) {
  if (book.batches.some(batch => batch.paidOutside?.evidence === paid.evidence) || book.receipts.some(receipt => receipt.evidence === paid.evidence)) {
    throw new Error('A payment with this evidence is already recorded')
  }
  const there = openThere(book, partnerId)
  if (paid.cents > here + there) {
    throw new Error(`The payment of ${usd(paid.cents)} is more than this partner is owed. ${usd(here)} was earned here and open on that day` +
      `${there ? ` and ${usd(there)} is open at the old tool` : ''}. Refunds are taken off and commission earned later is not counted. ` +
      'Record what was owed and settle the rest with the partner')
  }
}
