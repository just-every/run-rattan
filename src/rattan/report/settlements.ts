import type { Book, Receipt } from '../model.ts'
import { adjustmentRule, refundReviews, usedAmounts, type History } from '../payout/ledger.ts'
import { paidThere } from '../payout/outside.ts'
import { receivedCents } from '../payout/received.ts'
import { paidHistory, receiptTimes, verifiedWithholding, type ReportContext } from './withheld.ts'
import { nonblank, sum, utc } from './filters.ts'
import type { reportLedger } from './ledger.ts'
import type { Filters } from './filters.ts'

export type ReportException = {
  code: string
  recordId: string
  partnerId?: string
  batchId?: string
}

// A v0.1.37 receipt proves the net payment. The partner may still dispute
// the offset. Check selected refunds against prior payments on their sales
// before counting the offset as used. Only reconciled batches with a positive
// settlement through the report cutoff are in history.
function appliedRefundReviews(history: History[], { lines, facts, terms }: ReturnType<typeof reportLedger>) {
  const applied = new Map<string, { batchId: string; cents: number }>()
  const earlier = new Map<string, Set<History>>()
  for (const item of history) {
    const selected = item.batch.lineIds.map(id => lines.get(id)!)
    const prior = new Set<History>()
    for (const line of selected) {
      if (facts.get(line.factId)?.kind !== 'refund') continue
      for (const payment of earlier.get(line.saleId) ?? []) prior.add(payment)
    }
    if (prior.size) {
      const usage = usedAmounts([...prior])
      // Fully paid accruals no longer appear on the offset statement.
      const covered = new Set(selected)
      for (const id of usage.paid) {
        const line = lines.get(id)!
        if (line.factId === line.saleId) covered.add(line)
      }
      for (const [id, cents] of refundReviews(covered, facts, terms, usage)) {
        if (cents) applied.set(id, { batchId: item.batch.id, cents })
      }
    }
    for (const line of selected) {
      if (line.factId !== line.saleId) continue
      const payments = earlier.get(line.saleId) ?? new Set<History>()
      payments.add(item)
      earlier.set(line.saleId, payments)
    }
  }
  return applied
}

export function settlements(
  book: Book, filters: Filters, ledger: ReturnType<typeof reportLedger>, exceptions: ReportException[], ctx: ReportContext,
) {
  const { lines } = ledger
  const batches = new Map(book.batches.map(batch => [batch.id, batch]))
  const receiptsByBatch = new Map<string, Map<string, Receipt>>()
  const undatedReceipts = new Set<string>()
  const ambiguousReceiptIds = new Set<string>()
  const receiptsById = new Map<string, Receipt>()
  for (const receipt of book.receipts) {
    if (!filters.asOf(receipt.occurredAt)) {
      if (!utc(receipt.occurredAt)) undatedReceipts.add(receipt.batchId)
      continue
    }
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

  const history: History[] = []
  const reviewTerms = new Set(book.terms.filter(term => adjustmentRule(term) === 'manual-review').map(term => term.id))
  const batchRows = []
  const receiptRows = []
  const timed = { ...ctx, recordedAt: receiptTimes(book) }
  for (const batch of batches.values()) {
    if (batch.mode !== filters.mode || !filters.partner(batch.partnerId) || !filters.asOf(batch.cutoff)) continue
    const cutoff = utc(batch.cutoff)!
    const batchReceipts = receiptsByBatch.get(batch.id) ?? new Map<string, Receipt>()
    const lineIds = Array.isArray(batch.lineIds) ? [...new Set(batch.lineIds)] : []
    const batchLines = lineIds.map(id => lines.get(id))
    // A preparation can withhold every row. It reconciles no payment and
    // must never provide support for a receipt.
    const withheldOnly = batch.cents === 0 && Array.isArray(batch.lineIds) && lineIds.length === 0
      && batchReceipts.size === 0 && !undatedReceipts.has(batch.id)
      && (paidThere(batch) > 0 || verifiedWithholding(book, batch, lines, timed))
    const supported = withheldOnly || Number.isSafeInteger(batch.cents) && batch.cents > 0 && lineIds.length > 0
      && lineIds.length === batch.lineIds.length
      && batchLines.every(line => line && line.partnerId === batch.partnerId
        && utc(line.occurredAt)! <= cutoff && (batch.paidOutside || utc(line.maturesAt)! <= cutoff))
      && batch.cents <= sum(batchLines.map(line => line!.cents))
    if (!supported) {
      exceptions.push({ code: 'batch_not_reconciled', recordId: batch.id, partnerId: batch.partnerId })
    }

    const evidencedReceipts = []
    // A partner cannot inspect receipts for a batch whose line ownership failed validation.
    for (const receipt of supported || filters.partnerId === null ? batchReceipts.values() : []) {
      if (ambiguousReceiptIds.has(receipt.id) || !nonblank(receipt.evidence)
        || !Number.isSafeInteger(receipt.cents) || receipt.cents < 0
        || ((receipt.status === 'settled' || receipt.status === 'returned') && receipt.cents === 0)
        || utc(receipt.occurredAt)! < cutoff) {
        exceptions.push({ code: 'receipt_not_reconciled', recordId: receipt.id, partnerId: batch.partnerId })
        continue
      }
      evidencedReceipts.push(receipt)
    }

    const recordedSettledCents = sum(evidencedReceipts.map(receivedCents))
    const overBatch = supported && recordedSettledCents > batch.cents
    if (supported && !overBatch && recordedSettledCents > 0 && batchLines.some(line => reviewTerms.has(line!.termsId))) {
      const paid = paidHistory(book, batch, lines, evidencedReceipts)
      if (paid) history.push(paid)
    }
    if (overBatch) {
      exceptions.push({ code: 'settlement_exceeds_batch', recordId: batch.id, partnerId: batch.partnerId })
    }
    for (const receipt of evidencedReceipts) {
      const inPeriod = filters.inPeriod(receipt.occurredAt)
      const settledCents = receivedCents(receipt)
      receiptRows.push({
        id: receipt.id, batchId: batch.id, partnerId: batch.partnerId, status: receipt.status,
        occurredAt: receipt.occurredAt, cents: receipt.cents, recordedSettledCents: settledCents,
        reconciledSettledCents: supported && !overBatch ? settledCents : 0,
        inPeriod, ...(filters.includeNotes && {
          evidence: receipt.evidence, ...(receipt.returnEvidence && { returnEvidence: receipt.returnEvidence }) }),
      })
      if (inPeriod && (receipt.status === 'failed' || receipt.status === 'returned' || receipt.status === 'unknown')) {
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

  return {
    batches: batchRows, receipts: receiptRows,
    reviews: refundReviews(lines.values(), ledger.facts, ledger.terms, usedAmounts(history)),
    applied: appliedRefundReviews(history, ledger),
  }
}
