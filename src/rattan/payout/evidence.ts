import { Closed, type Book } from '../model.ts'
import { cents, changes, plan, planRules, snapshotsKey, sum, utc, type History, type PlanRule } from './ledger.ts'

// Native payout records use implicit USD cents, including historical closes.
// A conflicting declaration on any supporting record invalidates that inference.
export function requireUSD(record: object) {
  if ('currency' in record && record.currency !== 'USD') throw Error('Expected USD payout evidence')
}

function unique<T extends { id: string }>(records: T[], ids: Set<string>, prepared?: T[]) {
  const matches = records.filter(record => ids.has(record.id))
  if (matches.length !== ids.size || new Set(matches.map(record => record.id)).size !== ids.size) {
    throw Error('Missing or ambiguous payout evidence')
  }
  if (prepared && JSON.stringify(matches) !== JSON.stringify(prepared.filter(record => ids.has(record.id)))) {
    throw Error('Payout evidence changed since preparation')
  }
  for (const record of matches) requireUSD(record)
  return matches
}

export function verifyBatch(book: Book, item: History, earlier: History[], prepared?: Book) {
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
  if (prepared) {
    for (const record of [snapshot, ...snapshot.rows]) {
      if (('mode' in record && record.mode !== batch.mode) ||
          ('partnerId' in record && record.partnerId !== batch.partnerId)) {
        throw Error('Conflicting payout scope')
      }
    }
  }
  const amount = cents(batch.cents, 'Batch amount')
  if (amount <= 0 && !prepared) throw new Closed('Payout is closed to additional receipts',
    'This payout holds nothing to pay. If money already went out to this partner, call rattan.payout.prepare with a new id and paid {cents, evidence, occurredAt}.')
  if (amount < 0 || amount === 0 && (batch.lineIds.length || item.receipts.length)) {
    throw Error('Invalid payout balance')
  }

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
  // Exports also disclose withheld rows, including on a zero-value close.
  const evidence = prepared ? snapshot.rows : rows
  for (const row of evidence) requireUSD(row)
  const lines = unique(book.lines, new Set(evidence.map(row => row.lineId)), prepared?.lines)
  unique(book.terms, new Set(lines.map(line => line.termsId)), prepared?.terms)
  const facts = unique(book.facts, new Set(lines.flatMap(line => [line.saleId, line.factId])), prepared?.facts)
  if (facts.some(fact => cents(fact.cents, 'Source amount') < 0)) throw Error('Invalid payout source')
  // Another partner can be paid for a sale of this batch once its money was taken back. A batch that paid out
  // still takes a return and the repeated transfer, so nothing prepared after it counts against it.
  const batches = item.receipts.some(row => row.status === 'settled') ? book.batches.slice(0, book.batches.indexOf(batch) + 1) : book.batches
  const agrees = (rule: PlanRule) => {
    const expected = plan(prepared ?? { ...book, lines, batches }, batch, earlier, rule)
    return expected.every((row, i) => row.lineId === evidence[i]?.lineId) && !changes(expected, evidence).length
  }
  if (!planRules.some(rule => (amount === 0 || rule !== 'every-refund') && agrees(rule))) {
    throw Error('Reconcile the batch with its commission and source evidence')
  }
}
