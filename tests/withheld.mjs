import assert from 'node:assert/strict'

// Each case starts from the same native preparation, including both a reservation
// and a negative adjustment. Only the disposable fixture changes.
export const contradictions = {
  missing: (rows, book, snapshot) => {
    book.extra['payout.batches'] = book.extra['payout.batches'].filter(row => row !== snapshot)
  },
  missingSelection: (rows, book, snapshot) => {
    delete book.batches.find(batch => batch.id === snapshot.batchId).lineIds
  },
  undatedReceipt: (rows, book, snapshot) => {
    book.receipts.push({ id: 'forged', batchId: snapshot.batchId, cents: 1, status: 'settled',
      evidence: 'unsupported-transfer', occurredAt: '' })
  },
  undated: (rows, book, snapshot) => { delete snapshot.preparedAt },
  sparse: rows => { rows[0] = { lineId: rows[0].lineId, hold: 'collection-reserved', payableCents: 0 } },
  empty: rows => { rows.length = 0 },
  incomplete: rows => { rows.pop() },
  cents: rows => { rows[0].cents++ },
  remaining: rows => { rows[0].remainingCents++ },
  basis: rows => { rows[0].basis++ },
  fact: rows => { rows[0].factId = 'other-fact' },
  terms: rows => { rows[0].termsId = 'other-terms' },
  evidence: rows => { delete rows[0].sourceEvidence },
  maturity: rows => { rows[0].maturesAt = '2099-01-01' },
  sale: rows => { rows[0].saleId = 'other-sale' },
  duplicate: rows => { rows.push({ ...rows[0] }) },
  invented: rows => { rows[0].hold = 'invented' },
  wrongHold: rows => { rows[0].hold = 'immature' },
  payable: rows => { rows[0].payableCents = 1 },
  otherPartner: (rows, book) => { rows[0].lineId = book.batches[0].lineIds[0] },
  duplicateSnapshot: (rows, book, snapshot) => { book.extra['payout.batches'].push(structuredClone(snapshot)) },
  forged: (rows, book, snapshot) => {
    book.receipts.push({ id: 'forged', batchId: snapshot.batchId, cents: 1, status: 'settled',
      evidence: 'unsupported-transfer', occurredAt: snapshot.preparedAt })
  },
}

export function contradict(original, id, change) {
  const book = structuredClone(original)
  const snapshot = book.extra['payout.batches'].find(row => row.batchId === id)
  change(snapshot.rows, book, snapshot)
  return book
}

export function checkReport(report, id, settled, finance) {
  const batch = report.batches.find(row => row.id === id)
  assert.equal(batch.reconciledSettledCents, 0)
  assert.equal(report.totals.settledCents, settled)
  assert.equal(report.balances.settledCents, settled)
  if (finance) assert.doesNotMatch(JSON.stringify(report), /forged|unsupported-transfer/)
  return batch.reconciled === false && report.exceptions.some(e => e.recordId === id && e.code === 'batch_not_reconciled')
}
