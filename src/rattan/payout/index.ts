/**
 * PARTNER-010 payout reconciliation. All amounts are USD cents.
 *
 * payout.prepare: { id: 'close-june', partnerId: 'agency-7', mode: 'live',
 *                   cutoff: '2026-06-30T23:59:59Z' }
 * payout.export: { id: 'close-june' }
 * payout.record_receipts: { id: 'finance-event-37', batchId: 'close-june',
 *   status: 'settled', cents: 1600, evidence: 'finance-transfer-32',
 *   occurredAt: '2026-07-02T10:00:00Z', feeCents: 25 }
 *
 * A payment that already left outside this ledger is prepared and settled in one
 * step with paid: { cents, evidence, occurredAt }. See outside.ts.
 *
 * Batch IDs identify external payment items. Receipt IDs identify immutable
 * events and evidence identifies an external transfer across its statuses.
 * Each settled receipt credits an incremental amount. A settled receipt with no
 * prior pending receipt represents a completed transfer. A pending transfer
 * stays reserved until recorded settlements cover its stated amount (the whole
 * outstanding balance if unreported) or verified failure closes the remainder.
 * Submitted and unknown receipts can use zero cents when the amount is
 * unreported. feeCents is an optional verified deduction from settled cents.
 * A settled transfer the bank sent back is recorded as returned, with the same
 * evidence, its whole settled amount and returnEvidence, the bank's record of the
 * return. The batch owes that amount again. Pay it
 * on the same batch, or record failed with zero cents to leave it to the next one.
 *
 * A partner/mode has one open balance at a time. Terms minima apply to the net
 * balance using the highest included minimum. Known offsets outside the cutoff
 * hold that balance until eligible, unless the refunded sale's own held
 * commission covers them. Offsets are applied once at first settlement.
 * The host reconciles source lines and verifies external receipt identities and
 * status before calling these commands.
 */
import { isCompany } from '../access.ts'
import { Closed, type Batch, type Book, type Commands, type Context, type Data, type Receipt } from '../model.ts'
import { requireUSD, verifyBatch } from './evidence.ts'
import type { History, Row, Scope, Snapshot } from './ledger.ts'
import { checkPaid, paidOutside, usd } from './outside.ts'
import { earliest } from './received.ts'
import { allocations, cents, changes, hasPayableChanges, plan, progress, receiptTotal, snapshotsKey, sum, utc } from './ledger.ts'

const RECEIPTS = 'payout.receipts'
type ReceiptRecord = { receiptId: string; recordedAt: string; recordedBy: string; feeCents: number | null }

function inputKeys(input: Data, permitted: string[]) {
  if (input === null || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !permitted.includes(key))) {
    throw new Error('Expected flat payout fields')
  }
}

function field(input: Data, key: string): unknown {
  return Object.hasOwn(input, key) ? input[key] : undefined
}

function textField(input: Data, key: string): string {
  const value = field(input, key)
  if (typeof value !== 'string' || value.length === 0) throw new Error(`${key} must be a nonempty string`)
  return value
}

function requireOperator(ctx: Context) {
  if (!isCompany(ctx)) throw new Error('Payout evidence requires owner or delegated company access')
}

function historyFor(book: Book, scope: Pick<Scope, 'partnerId' | 'mode'>): History[] {
  const snapshots = new Map((book.extra[snapshotsKey] as (Snapshot & Data)[] | undefined ?? [])
    .map(snapshot => [snapshot.batchId, snapshot]))
  const recorded = new Set((book.extra[RECEIPTS] as ReceiptRecord[] | undefined ?? [])
    .map(record => record.receiptId))
  return book.batches
    .filter(batch => batch.partnerId === scope.partnerId && batch.mode === scope.mode)
    .map(batch => {
      const snapshot = snapshots.get(batch.id)
      const receipts = book.receipts.filter(receipt => receipt.batchId === batch.id)
      if (!snapshot || receipts.some(receipt => !recorded.has(receipt.id))) {
        throw new Error(`Payout ${batch.id} has history that requires reconciliation`)
      }
      return { batch, snapshot, receipts }
    })
}

// A bank can return a transfer after the next batch was prepared. That batch keeps the history it was planned on.
function asPrepared(book: Book, item: History, preparedAt: string): History {
  const recordedAt = new Map((book.extra[RECEIPTS] as ReceiptRecord[] | undefined ?? [])
    .map(record => [record.receiptId, record.recordedAt]))
  const later = item.receipts.findIndex(row => row.status === 'returned' && recordedAt.get(row.id)! > preparedAt)
  // Only a batch nothing had replaced can take a return.
  return later < 0 ? item
    : { ...item, snapshot: { ...item.snapshot, supersededBy: null }, receipts: item.receipts.slice(0, later) }
}

function selectHistory(book: Book, batch: Batch) {
  const history = historyFor(book, batch)
  const index = history.findIndex(item => item.batch.id === batch.id)
  if (index < 0) throw new Error('Unknown payout batch')
  const item = history[index]
  return { item, later: history.slice(index + 1),
    earlier: history.slice(0, index).map(prior => asPrepared(book, prior, item.snapshot.preparedAt)) }
}

function findBatch(book: Book, id: string): Batch {
  const batch = book.batches.find(batch => batch.id === id)
  if (!batch) throw new Error('Unknown payout batch')
  return batch
}

function partnerRow(row: Row) {
  const { reason, sourceEvidence, ...visible } = row
  return visible
}

function statement(
  book: Book, item: History, earlier: History[], now: string, companyView: boolean,
  newRecord?: ReceiptRecord,
) {
  const { batch, snapshot } = item
  const state = progress(item)
  const { status, last, settledCents, outstandingCents, pending } = state
  const differences = changes(snapshot.rows, plan(book, batch, earlier))
  const exposeRow = companyView ? (row: Row) => ({ ...row }) : partnerRow
  const selected = allocations(snapshot.rows, settledCents)
  const records = new Map((book.extra[RECEIPTS] as ReceiptRecord[] | undefined ?? [])
    .map(record => [record.receiptId, record]))
  if (newRecord) records.set(newRecord.receiptId, newRecord)
  const receipts = item.receipts.map(receipt => {
    const record = records.get(receipt.id)
    const feeCents = record?.feeCents ?? null
    const netCents = receipt.status === 'settled' && feeCents !== null ? receipt.cents - feeCents : null
    return {
      ...receipt, feeCents, netCents,
      ...(companyView && record ? { recordedAt: record.recordedAt, recordedBy: record.recordedBy } : {}),
    }
  })
  const settled = receipts.filter(receipt => receipt.status === 'settled')
  const feesUnknown = settled.some(receipt => receipt.feeCents === null)
  const stale = hasPayableChanges(differences)
  const availableToSubmitCents = companyView && !stale && !snapshot.supersededBy &&
    !pending && last?.status !== 'failed' ? outstandingCents : 0

  return {
    ...batch, lineIds: [...batch.lineIds], currency: 'USD',
    statementAt: now, preparedAt: snapshot.preparedAt,
    ...(companyView ? { preparedBy: snapshot.preparedBy } : {}),
    status, stale, supersededBy: snapshot.supersededBy,
    pendingTransfer: pending && last ? {
      evidence: last.evidence,
      cents: state.declaredCents === undefined ? null : state.attemptRemainingCents,
    } : null,
    changes: differences.map(({ lineId, before, after }) => ({
      lineId, before: before && exposeRow(before), after: after && exposeRow(after),
    })),
    lines: selected.map(({ row, settled, appliedOffset }) => ({
      ...exposeRow(row), settledCents: settled, appliedOffsetCents: appliedOffset,
    })),
    withheld: snapshot.rows.filter(row => row.hold !== null).map(exposeRow),
    grossCents: sum(selected.map(({ row }) => Math.max(row.remainingCents, 0))),
    offsetCents: sum(selected.map(({ row }) => Math.max(-row.remainingCents, 0))),
    settledCents, outstandingCents, availableToSubmitCents, receipts, feesUnknown,
    recordedFeeCents: sum(settled.map(receipt => receipt.feeCents ?? 0)),
    netSettledCents: feesUnknown ? null : settledCents - sum(settled.map(receipt => receipt.feeCents ?? 0)),
  }
}

const statuses: ReadonlySet<unknown> = new Set(['submitted', 'settled', 'failed', 'returned', 'unknown'])

function prepare(book: Book, input: Data, ctx: Context) {
  requireOperator(ctx)
  inputKeys(input, ['id', 'partnerId', 'mode', 'cutoff', 'paid'])
  const id = textField(input, 'id')
  const partnerId = textField(input, 'partnerId')
  const mode = field(input, 'mode')
  if (mode !== 'live' && mode !== 'test' && mode !== 'shadow') throw new Error('Invalid payout mode')
  const paid = paidOutside(field(input, 'paid'))
  const cutoff = utc(field(input, 'cutoff') ?? paid?.occurredAt, 'Payout cutoff')
  const now = utc(ctx.now, 'Context time')
  if (cutoff > now) throw new Error('Payout cutoff is in the future')
  if (paid && mode !== 'live') throw new Error('Only a live payout can have been paid')
  if (paid && (paid.occurredAt < cutoff || paid.occurredAt > now)) throw new Error('paid.occurredAt must be between the cutoff and now. Leave cutoff out to use the day of the payment')
  if (!book.partners.some(partner => partner.id === partnerId)) throw new Error('Unknown partner')

  const existing = book.batches.find(batch => batch.id === id)
  if (existing) {
    if (existing.partnerId !== partnerId || existing.mode !== mode || existing.cutoff !== cutoff ||
        JSON.stringify(existing.paidOutside) !== JSON.stringify(paid)) {
      throw new Error('Payout ID already has different preparation fields')
    }
    const { item, earlier } = selectHistory(book, existing)
    return statement(book, item, earlier, now, true)
  }

  const scope: Scope = { partnerId, mode, cutoff, ...(paid && { paidOutside: paid }) }
  const history = historyFor(book, scope)
  const rows = plan(book, scope, history)
  const amount = sum(rows.map(row => row.payableCents))
  if (paid) checkPaid(book, partnerId, paid, amount)
  const retire: Snapshot[] = []
  if (amount > 0) {
    for (const item of history) {
      const state = progress(item)
      if (item.snapshot.supersededBy || state.outstandingCents === 0) continue
      if (state.pending) throw new Closed(`Payout ${item.batch.id} has an unresolved transfer`,
        `First record what became of that transfer on ${item.batch.id} with rattan.payout.record_receipts. Then prepare this payout again.`)
      // A prepared positive batch already carries a payable reference. The
      // finance system may have used it before any receipt reached Rattan.
      if (state.last?.status !== 'failed') throw new Closed(`Payout ${item.batch.id} already reserves this balance`,
        `Pay ${item.batch.id} and record it with rattan.payout.record_receipts. If no money left for it and none will, record status failed with 0 cents on it, then prepare this payout again.`)
      retire.push(item.snapshot)
    }
  }

  const batch: Batch = { id, ...scope, lineIds: rows.filter(row => row.hold === null).map(row => row.lineId), cents: amount }
  const snapshot = { batchId: id, preparedAt: now, preparedBy: ctx.actor, rows, supersededBy: null }
  const result = statement(book, { batch, snapshot, receipts: [] }, history, now, true)
  for (const old of retire) old.supersededBy = id
  const snapshots = book.extra[snapshotsKey] ??= []
  book.batches.push(batch)
  snapshots.push(snapshot)
  if (!paid || amount === 0) return result
  // Staged and settled in one step, so nobody can pay this batch again. What it did not cover waits for the next one.
  const { evidence, occurredAt } = paid, settled = { batchId: id, evidence, cents: Math.min(paid.cents, amount) }
  const whole = recordReceipt(book, { ...settled, id: `${id}/paid`, status: 'settled', occurredAt }, ctx)
  return settled.cents === amount ? whole
    : recordReceipt(book, { ...settled, id: `${id}/rest`, status: 'failed', cents: 0, occurredAt: now }, ctx)
}

function exportId(input: Data) {
  inputKeys(input, ['id'])
  return textField(input, 'id')
}

// The signed company export must establish the original preparation and
// every retained transfer before asking policy to admit the statement.
export function exportEvidence(book: Book, input: Data, ctx: Context,
                               posted: { book: Book; preparedBy: string; preparedAt: string }) {
  requireOperator(ctx)
  const id = exportId(input)
  const { item, earlier: prior, later } = selectHistory(book, findBatch(book, id))
  const { item: original, earlier } = selectHistory(posted.book, findBatch(posted.book, id))
  const now = utc(ctx.now, 'Context time')
  // Supersession is the only later change to the preparation itself.
  if (posted.preparedBy !== item.snapshot.preparedBy || posted.preparedAt !== item.snapshot.preparedAt ||
      posted.preparedAt > now || original.receipts.length && !original.batch.paidOutside ||
      JSON.stringify(original.receipts) !== JSON.stringify(item.receipts.slice(0, original.receipts.length)) ||
      JSON.stringify(original.batch) !== JSON.stringify(item.batch) ||
      JSON.stringify(original.snapshot) !== JSON.stringify({ ...item.snapshot, supersededBy: null })) {
    throw new Error('Payout does not match its recorded preparation')
  }
  verifyBatch(book, item, earlier, posted.book)
  verifyReceipts(book, item, now)
  // A positive preparation closes over the previous allocations. Only the
  // next positive close in this scope can replace a failed remainder.
  if (item.batch.cents > 0) {
    if (JSON.stringify(prior) !== JSON.stringify(earlier)) throw Error('Prior payout history changed')
    const replacement = later.find(({ batch, snapshot }) => batch.cents > 0 &&
      progress(asPrepared(book, item, snapshot.preparedAt)).outstandingCents > 0)?.batch
    if (replacement && progress(item).last?.status !== 'failed' ||
        item.snapshot.supersededBy !== (replacement?.id ?? null)) throw Error('Invalid payout replacement')
  } else if (item.snapshot.supersededBy !== null) throw Error('Invalid payout replacement')
  return item
}

function exportStatement(book: Book, input: Data, ctx: Context) {
  const companyView = isCompany(ctx)
  if (!companyView && (ctx.role !== 'finance' || !ctx.partnerId)) throw new Error('Payout statement access denied')
  const id = exportId(input)
  const batch = book.batches.find(batch => batch.id === id)
  if (!batch && companyView) throw new Error('Unknown payout batch')
  if (!batch || (!companyView && (batch.partnerId !== ctx.partnerId || !book.partners
    .find(partner => partner.id === ctx.partnerId)?.contacts
    .some(contact => contact.email === ctx.actor && contact.role === 'finance')))) {
    throw new Error('Payout statement access denied')
  }
  const { item, earlier } = selectHistory(book, batch)
  return statement(book, item, earlier, utc(ctx.now, 'Context time'), companyView)
}

function parseReceipt(input: Data) {
  inputKeys(input, ['id', 'batchId', 'status', 'cents', 'evidence', 'returnEvidence', 'occurredAt', 'feeCents'])
  const id = textField(input, 'id')
  const batchId = textField(input, 'batchId')
  const evidence = textField(input, 'evidence')
  if (!evidence.trim()) throw new Error('Verified transfer evidence is required')
  const status = field(input, 'status')
  if (!statuses.has(status)) throw new Error('Invalid payout receipt status')
  const amount = cents(field(input, 'cents'), 'Receipt amount')
  if (amount < 0 || ((status === 'settled' || status === 'returned') && amount === 0)) throw new Error('Invalid receipt amount')
  const feeCents = Object.hasOwn(input, 'feeCents') ? cents(field(input, 'feeCents'), 'Receipt fee') : null
  if (feeCents !== null && (status !== 'settled' || feeCents < 0 || feeCents > amount)) {
    throw new Error('Invalid settlement fee')
  }
  const occurredAt = utc(field(input, 'occurredAt'), 'Receipt occurrence')
  if (!id.trim() || !batchId.trim()) throw new Error('Receipt and batch IDs are required')
  const returnEvidence = field(input, 'returnEvidence')
  if ((status === 'returned') !== (typeof returnEvidence === 'string' && returnEvidence.trim() !== '')) {
    throw new Error('returnEvidence is the bank’s own record of a returned transfer. Give it with status returned and leave it out otherwise')
  }
  const receipt: Receipt = { id, batchId, evidence, status: status as Receipt['status'], cents: amount, occurredAt,
    ...(status === 'returned' ? { returnEvidence: returnEvidence as string } : {}) }
  return { receipt, feeCents }
}

function checkTransition(item: History, receipt: Receipt) {
  const { evidence, status, cents: amount, occurredAt } = receipt
  const state = progress(item)
  const { last, outstandingCents, pending } = state
  const attempts = item.receipts.filter(row => row.evidence === evidence)
  if (status === 'returned') {
    if (pending) throw new Error('Reconcile the pending transfer before recording a return')
    if (amount !== receiptTotal(attempts)) {
      throw new Error('A return needs the evidence and the whole settled amount of the transfer that came back')
    }
    if (attempts.some(row => occurredAt < row.occurredAt)) throw new Error('Return predates its transfer')
    return
  }
  if (outstandingCents <= 0 || last?.status === 'failed') {
    throw new Error('Payout is closed to additional receipts')
  }
  const earlierDistinctSettlement = status === 'settled' && attempts.length === 0
  if (last && occurredAt < last.occurredAt && !earlierDistinctSettlement) {
    throw new Error(`Receipt predates the last recorded transfer event, ${last.status} at ${last.occurredAt}. Use that time or a later one`)
  }
  if (pending) {
    if (last?.evidence !== evidence) throw new Error('Reconcile the pending transfer before recording a replacement')
    if (attempts.some(row => row.status === status && row.cents === amount && row.occurredAt === occurredAt)) {
      throw new Error('Transfer event is already recorded under another receipt ID')
    }
    if (status === 'submitted' || (status === 'unknown' && last.status === 'unknown')) {
      throw new Error('Receipt repeats a transfer state or does not resolve it')
    }
    const limit = outstandingCents + state.attemptSettledCents
    const inconsistentReport = status === 'unknown' && amount !== 0 &&
      (state.declaredCents !== undefined ? amount !== state.declaredCents :
        amount <= state.attemptSettledCents || amount > limit)
    if (inconsistentReport || (status !== 'unknown' && amount > state.attemptRemainingCents)) {
      throw new Error('Receipt amount conflicts with the pending transfer')
    }
  } else {
    // A completed partial transfer can be followed by verified closure of
    // the unpaid remainder on that same reference. So can a returned one. It cannot settle twice.
    const closingRemainder = status === 'failed' && amount === 0 &&
      (last?.status === 'settled' || last?.status === 'returned') && last.evidence === evidence
    if (attempts.length > 0 && !closingRemainder) throw new Error('Transfer evidence already has a terminal receipt')
    if (amount > outstandingCents) throw new Closed(`This transfer of ${usd(amount)} is more than the ${usd(outstandingCents)} still outstanding on this payout`,
      'Check the sum on the bank’s line. If more did leave, record the open sum here with that line as evidence and keep the rest in a list of your own. Rattan cannot hold it, so tell the owner, who takes it off the next payment by hand or asks for it back.')
  }
}

// Validate the retained events in recording order, including pending attempts.
// A duplicate ID, conflicting transfer or untracked event is never a credit.
function verifyReceipts(book: Book, item: History, now: string) {
  const records = (book.extra[RECEIPTS] ?? []) as ReceiptRecord[]
  const prior: History = { ...item, receipts: [] }
  for (const row of item.receipts) {
    const matches = records.filter(record => record.receiptId === row.id)
    const [record] = matches
    if (matches.length !== 1 || !record.recordedBy.trim() ||
        book.receipts.some(other => other !== row && (other.id === row.id ||
          other.evidence === row.evidence && other.batchId !== row.batchId))) {
      throw new Error('Ambiguous payout receipt history')
    }
    requireUSD(row)
    requireUSD(record)
    const { currency, ...fields } = row as Receipt & { currency?: string }
    const { receipt } = parseReceipt(record.feeCents === null ? fields : { ...fields, feeCents: record.feeCents })
    const recordedAt = utc(record.recordedAt, 'Recording')
    if (receipt.occurredAt !== row.occurredAt || receipt.occurredAt < earliest(receipt.status, item.batch.cutoff, item.snapshot.preparedAt) ||
        receipt.occurredAt > recordedAt || recordedAt > now) throw new Error('Invalid receipt history timeline')
    checkTransition(prior, receipt)
    prior.receipts.push(receipt)
  }
}

// Classification and recording must agree on the same native validation.
export function planReceipt(book: Book, input: Data, ctx: Context) {
  requireOperator(ctx)
  const { receipt, feeCents } = parseReceipt(input)
  const { id, batchId, evidence, status, occurredAt } = receipt
  const now = utc(ctx.now, 'Context time')
  const batch = findBatch(book, batchId)
  const { item, earlier } = selectHistory(book, batch)
  verifyBatch(book, item, earlier)
  verifyReceipts(book, item, now)
  if (occurredAt > now) throw new Error('Receipt occurrence is in the future')
  if (occurredAt < earliest(status, batch.cutoff, item.snapshot.preparedAt)) {
    throw new Error(status === 'settled' || status === 'returned'
      ? 'The transfer went out before this payout’s cutoff. Record it on a payout with a cutoff no later than the transfer'
      : 'Receipt occurrence is before the payout was prepared')
  }
  const previous = book.receipts.find(row => row.id === id)
  const recorded = (book.extra[RECEIPTS] as ReceiptRecord[] | undefined)?.find(row => row.receiptId === id)
  if (previous) {
    if (!recorded || recorded.feeCents !== feeCents ||
        (Object.keys(receipt) as (keyof Receipt)[]).some(key => previous[key] !== receipt[key])) {
      throw new Error('Receipt ID already has different evidence or fields')
    }
    return { item, earlier, now, receipt, record: null }
  }
  if (recorded) throw new Error('Receipt record is missing its event')
  if (book.receipts.some(row => row.evidence === evidence && row.batchId !== batchId) ||
      book.batches.some(row => row.paidOutside?.evidence === evidence && row.id !== batchId)) {
    throw new Error('Transfer evidence already belongs to another payout')
  }
  if (item.snapshot.supersededBy) {
    if (status === 'returned') throw new Closed('This payout’s unpaid remainder already moved to a later payout, so it cannot take a return.',
      'Do not send this again. Pay the same amount again in finance and keep the bank’s line. The transfer recorded here then stands for that payment. Do not record it on another payout.')
    throw new Error('Payout is closed to additional receipts')
  }
  checkTransition(item, receipt)
  if (status === 'submitted' && hasPayableChanges(changes(item.snapshot.rows, plan(book, batch, earlier)))) {
    throw new Error('Payout is stale. Export it to inspect the changed lines.')
  }
  const record = { receiptId: id, recordedAt: now, recordedBy: ctx.actor, feeCents }
  return { item, earlier, now, receipt, record }
}

function recordReceipt(book: Book, input: Data, ctx: Context) {
  const { item, earlier, now, receipt, record } = planReceipt(book, input, ctx)
  if (!record) return statement(book, item, earlier, now, true)
  const result = statement(book, { ...item, receipts: [...item.receipts, receipt] }, earlier, now, true, record)
  const records = book.extra[RECEIPTS] ??= []
  book.receipts.push(receipt)
  records.push(record)
  return result
}

export const commands: Commands = {
  'payout.prepare': prepare,
  'payout.export': exportStatement,
  'payout.record_receipts': recordReceipt,
}
