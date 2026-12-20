import type { Book } from '../model.ts'
import { cents, changes, plan, snapshotsKey, sum, utc, type History } from './ledger.ts'

// Native payout records use implicit USD cents, including historical closes.
// A conflicting declaration on any supporting record invalidates that inference.
export function requireUSD(record: object) {
  if ('currency' in record && record.currency !== 'USD') throw Error('Expected USD payout evidence')
}

function unique<T extends { id: string }>(records: T[], ids: Set<string>) {
  const matches = records.filter(record => ids.has(record.id))
  if (matches.length !== ids.size || new Set(matches.map(record => record.id)).size !== ids.size) {
    throw Error('Missing or ambiguous payout evidence')
  }
  for (const record of matches) requireUSD(record)
  return matches
}

export function verifyBatch(book: Book, item: History, earlier: History[]) {
  const { batch, snapshot } = item
  unique(book.batches, new Set([batch.id]))
  unique(book.partners, new Set([batch.partnerId]))
  requireUSD(snapshot)
  if (!['live', 'test', 'shadow'].includes(batch.mode) || !batch.partnerId.trim() ||
      !Array.isArray(batch.lineIds) || !Array.isArray(snapshot.rows) ||
      typeof snapshot.preparedBy !== 'string' || !snapshot.preparedBy.trim() ||
      snapshot.supersededBy !== null && !snapshot.supersededBy?.trim() ||
      utc(snapshot.preparedAt, 'Preparation') !== snapshot.preparedAt ||
      utc(batch.cutoff, 'Cutoff') !== batch.cutoff || snapshot.preparedAt < batch.cutoff ||
      book.extra[snapshotsKey].filter(row => row.batchId === batch.id).length !== 1) {
    throw Error('Invalid or ambiguous payout preparation')
  }
  if (cents(batch.cents, 'Batch amount') <= 0) throw Error('Payout is closed to additional receipts')

  // Reproduce only the original allocation. Later corrections can make a
  // statement stale without cancelling an external settlement against it.
  const rows = snapshot.rows.filter(row => row.hold === null)
  const ids = new Set(batch.lineIds)
  if (ids.size !== batch.lineIds.length || rows.length !== ids.size ||
      new Set(snapshot.rows.map(row => row.lineId)).size !== snapshot.rows.length ||
      rows.some((row, i) => row.lineId !== batch.lineIds[i]) ||
      sum(rows.map(row => cents(row.payableCents, 'Allocation'))) !== batch.cents) {
    throw Error('Batch does not match the prepared allocation')
  }
  for (const row of rows) requireUSD(row)
  const lines = unique(book.lines, ids)
  unique(book.terms, new Set(lines.map(line => line.termsId)))
  const facts = unique(book.facts, new Set(lines.flatMap(line => [line.saleId, line.factId])))
  if (facts.some(fact => cents(fact.cents, 'Source amount') < 0)) throw Error('Invalid payout source')
  const expected = plan({ ...book, lines }, batch, earlier)
  if (expected.some((row, i) => row.lineId !== batch.lineIds[i]) || changes(expected, rows).length) {
    throw Error('Reconcile the batch with its commission and source evidence')
  }
}
