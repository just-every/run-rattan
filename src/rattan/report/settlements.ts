import type { Book, Line, Receipt } from '../model.ts'
import { snapshotsKey } from '../payout/ledger.ts'
import { nonblank, sum, utc } from './filters.ts'
import type { Filters } from './filters.ts'

export type ReportException = {
  code: string
  recordId: string
  partnerId?: string
}

export function settlements(
  book: Book, filters: Filters, lines: Map<string, Line>, exceptions: ReportException[],
) {
  const batches = new Map(book.batches.map(batch => [batch.id, batch]))
  const receiptsByBatch = new Map<string, Map<string, Receipt>>()
  const ambiguousReceiptIds = new Set<string>()
  const receiptsById = new Map<string, Receipt>()
  for (const receipt of book.receipts) {
    if (!filters.asOf(receipt.occurredAt)) continue
    const batch = batches.get(receipt.batchId)
    if (!batch) {
      if (filters.partnerId === null && filters.inPeriod(receipt.occurredAt)) {
        exceptions.push({ code: 'receipt_without_batch', recordId: receipt.id })
      }
      continue
    }
    if (batch.mode !== filters.mode || !filters.asOf(batch.cutoff)) continue

    if (!filters.partner(batch.partnerId)) continue
    const previous = receiptsById.get(receipt.id)
    if (previous && (receipt.batchId !== previous.batchId || receipt.cents !== previous.cents
      || receipt.evidence !== previous.evidence || receipt.occurredAt !== previous.occurredAt
      || receipt.status !== previous.status)) ambiguousReceiptIds.add(receipt.id)
    receiptsById.set(receipt.id, receipt)

    const batchReceipts = receiptsByBatch.get(batch.id) ?? new Map<string, Receipt>()
    batchReceipts.set(receipt.id, receipt)
    receiptsByBatch.set(batch.id, batchReceipts)
  }

  const snapshots = new Map((book.extra[snapshotsKey] ?? []).map(row => [row.batchId, row.rows]))
  const batchRows = []
  const receiptRows = []
  for (const batch of batches.values()) {
    if (batch.mode !== filters.mode || !filters.partner(batch.partnerId) || !filters.asOf(batch.cutoff)) continue
    const cutoff = utc(batch.cutoff)!
    const batchReceipts = receiptsByBatch.get(batch.id) ?? new Map<string, Receipt>()
    const lineIds = [...new Set(batch.lineIds)]
    const batchLines = lineIds.map(id => lines.get(id))
    // A preparation can withhold every row. It reconciles no payment and
    // must never provide support for a receipt.
    const rows = snapshots.get(batch.id)
    const withheldOnly = batch.cents === 0 && lineIds.length === 0 && batchReceipts.size === 0
      && Array.isArray(rows) && rows.every(row => nonblank(row?.hold) && row.payableCents === 0
        && lines.get(row.lineId)?.partnerId === batch.partnerId)
    const supported = withheldOnly || Number.isSafeInteger(batch.cents) && batch.cents > 0 && lineIds.length > 0
      && lineIds.length === batch.lineIds.length
      && batchLines.every(line => line && line.partnerId === batch.partnerId
        && utc(line.occurredAt)! <= cutoff && utc(line.maturesAt)! <= cutoff)
      && batch.cents <= sum(batchLines.map(line => line!.cents))
    if (!supported) {
      exceptions.push({ code: 'batch_not_reconciled', recordId: batch.id, partnerId: batch.partnerId })
    }

    const evidencedReceipts = []
    // A partner cannot inspect receipts for a batch whose line ownership failed validation.
    for (const receipt of supported || filters.partnerId === null ? batchReceipts.values() : []) {
      if (ambiguousReceiptIds.has(receipt.id) || !nonblank(receipt.evidence)
        || !Number.isSafeInteger(receipt.cents) || receipt.cents < 0
        || (receipt.status === 'settled' && receipt.cents === 0)
        || utc(receipt.occurredAt)! < cutoff) {
        exceptions.push({ code: 'receipt_not_reconciled', recordId: receipt.id, partnerId: batch.partnerId })
        continue
      }
      evidencedReceipts.push(receipt)
    }

    const recordedSettledCents = sum(evidencedReceipts
      .filter(receipt => receipt.status === 'settled').map(receipt => receipt.cents))
    const overBatch = supported && recordedSettledCents > batch.cents
    if (overBatch) {
      exceptions.push({ code: 'settlement_exceeds_batch', recordId: batch.id, partnerId: batch.partnerId })
    }
    for (const receipt of evidencedReceipts) {
      const inPeriod = filters.inPeriod(receipt.occurredAt)
      const settledCents = receipt.status === 'settled' ? receipt.cents : 0
      receiptRows.push({
        id: receipt.id, batchId: batch.id, partnerId: batch.partnerId, status: receipt.status,
        occurredAt: receipt.occurredAt, cents: receipt.cents, recordedSettledCents: settledCents,
        reconciledSettledCents: supported && !overBatch ? settledCents : 0,
        inPeriod, ...(filters.partnerId === null && { evidence: receipt.evidence }),
      })
      if (inPeriod && (receipt.status === 'failed' || receipt.status === 'unknown')) {
        exceptions.push({ code: 'receipt_' + receipt.status, recordId: receipt.id, partnerId: batch.partnerId })
      }
    }
    batchRows.push({
      id: batch.id, partnerId: batch.partnerId, cutoff: batch.cutoff,
      lineIds: supported ? lineIds : [], cents: Number.isSafeInteger(batch.cents) ? batch.cents : null,
      recordedSettledCents, reconciledSettledCents: supported && !overBatch ? recordedSettledCents : 0,
      inPeriod: filters.inPeriod(batch.cutoff), reconciled: supported && !overBatch,
    })
  }

  return { batches: batchRows, receipts: receiptRows }
}
