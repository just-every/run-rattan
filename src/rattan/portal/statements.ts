import type { Book, Fact } from '../model.ts'
import { millis } from './validation.ts'

function sumCents(amounts: number[]): number {
  let total = 0n
  for (const cents of amounts) {
    if (!Number.isSafeInteger(cents)) throw new Error('Invalid commission cents')
    total += BigInt(cents)
  }
  const cents = Number(total)
  if (!Number.isSafeInteger(cents)) throw new Error('Commission total out of range')
  return cents
}

export function financeView(book: Book, partnerId: string, sharing: 'summary' | 'detail', now: number) {
  const facts = new Map<string, Fact>()
  if (sharing === 'detail') {
    for (const fact of book.facts) {
      if (fact.mode === 'live' && millis(fact.occurredAt) <= now) facts.set(fact.id, fact)
    }
  }

  const lines = book.lines.filter(line =>
    line.partnerId === partnerId && line.mode === 'live' && millis(line.occurredAt) <= now)
  const items = lines.map(line => {
    const fact = facts.get(line.factId)
    const reason = fact?.saleId === line.saleId &&
      (fact.kind !== 'sale' || (fact.id === line.saleId && line.cents >= 0)) ? fact.kind : null
    return {
      id: line.id,
      termsId: line.termsId,
      cents: line.cents,
      occurredAt: line.occurredAt,
      maturesAt: line.maturesAt,
      ...(sharing === 'detail' ? { saleId: line.saleId, basis: line.basis, reason } : {}),
    }
  })

  const lineOwners = new Map<string, string | null>()
  for (const line of book.lines) {
    lineOwners.set(line.id, lineOwners.has(line.id) ? null : line.partnerId)
  }
  const ownItems = new Map(items.map(item => [item.id, item]))
  const batches = book.batches.filter(batch =>
    batch.partnerId === partnerId && batch.mode === 'live' && millis(batch.cutoff) <= now &&
    batch.lineIds.length > 0 && new Set(batch.lineIds).size === batch.lineIds.length &&
    batch.lineIds.every(id => lineOwners.get(id) === partnerId && ownItems.has(id)))
  const batchCounts = new Map<string, number>()
  for (const batch of book.batches) {
    batchCounts.set(batch.id, (batchCounts.get(batch.id) ?? 0) + 1)
  }
  const ownBatchIds = new Set(batches.filter(batch => batchCounts.get(batch.id) === 1).map(batch => batch.id))
  const receiptsByBatch = new Map<string, typeof book.receipts>()
  for (const receipt of book.receipts) {
    if (ownBatchIds.has(receipt.batchId) && millis(receipt.occurredAt) <= now) {
      const receipts = receiptsByBatch.get(receipt.batchId) ?? []
      receipts.push(receipt)
      receiptsByBatch.set(receipt.batchId, receipts)
    }
  }
  const statements = batches.filter(batch => ownBatchIds.has(batch.id)).map(batch => ({
    id: batch.id,
    cutoff: batch.cutoff,
    cents: batch.cents,
    items: batch.lineIds.map(id => ownItems.get(id)),
    receipts: (receiptsByBatch.get(batch.id) ?? []).map(receipt => ({
      id: receipt.id,
      status: receipt.status,
      cents: receipt.cents,
      occurredAt: receipt.occurredAt,
    })),
  }))

  return {
    earnings: {
      accruedCents: sumCents(lines.map(line => line.cents)),
      maturedCents: sumCents(lines.filter(line => millis(line.maturesAt) <= now).map(line => line.cents)),
      heldCents: sumCents(lines.filter(line => millis(line.maturesAt) > now).map(line => line.cents)),
    },
    items,
    statements,
  }
}
