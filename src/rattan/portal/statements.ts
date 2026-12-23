import type { Book, Fact, Line } from '../model.ts'
import { wentBack } from '../migration/went-back.ts'
import { receivedCents } from '../payout/received.ts'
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
  // An adjustment names the partner's own commission entry it changes, so a refund
  // after settlement reads as a separate entry against the original.
  const isAdjustment = (line: Line) => !(line.factId === line.saleId && line.cents >= 0)
  const adjusts = (line: Line) => isAdjustment(line)
    ? lines.find(other => other !== line && other.saleId === line.saleId && other.claimId === line.claimId &&
        !isAdjustment(other) && other.cents > 0)?.id ?? null
    : null
  // A correction can undo a refund as well as the original sale. Follow the
  // recorded predecessor only within this partner's visible ledger.
  const predecessors = new Map((book.extra.commission ?? []).map(row => [row.lineId, row.previousLineId]))
  const visible = new Map(lines.map(line => [line.id, line]))
  const items = lines.map(line => {
    const previousId = predecessors.get(line.id)
    const previous = typeof previousId === 'string' ? visible.get(previousId) : undefined
    const correction = previous && previous !== line && previous.saleId === line.saleId
      && previous.factId === line.factId && previous.claimId === line.claimId && previous.termsId === line.termsId
    const fact = facts.get(line.factId)
    const reason = fact?.saleId !== line.saleId ? null
      : correction ? 'correction'
      : fact.kind !== 'sale' || (fact.id === line.saleId && line.cents >= 0) ? fact.kind : null
    return {
      id: line.id,
      termsId: line.termsId,
      cents: line.cents,
      occurredAt: line.occurredAt,
      maturesAt: line.maturesAt,
      adjusts: correction ? previous.id : adjusts(line),
      ...(sharing === 'detail' ? { saleId: line.saleId, claimId: line.claimId, basis: line.basis, reason } : {}),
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

  const settled = statements.flatMap(statement => statement.receipts).map(receivedCents)
  const inStatement = new Set(statements.flatMap(statement => statement.items.map(item => item?.id)))
  const accrued = sumCents(lines.map(line => line.cents))
  return {
    balance: {
      commissionCents: sumCents(lines.filter(line => !isAdjustment(line)).map(line => line.cents)),
      adjustmentCents: sumCents(lines.filter(isAdjustment).map(line => line.cents)),
      settledCents: sumCents(settled),
      outstandingCents: accrued - sumCents(settled),
      ...(wentBack(book, partnerId) ? { paidElsewhere: 'This programme went back to the tool it used before. That tool pays what is still owed, so nothing more is paid from here.' } : {}),
      // Entries no statement has carried yet, such as a refund after settlement.
      unstatedItemIds: items.filter(item => !inStatement.has(item.id)).map(item => item.id),
    },
    earnings: {
      accruedCents: accrued,
      maturedCents: sumCents(lines.filter(line => millis(line.maturesAt) <= now).map(line => line.cents)),
      heldCents: sumCents(lines.filter(line => millis(line.maturesAt) > now).map(line => line.cents)),
    },
    items,
    statements,
  }
}
