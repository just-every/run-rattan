import type { Batch, Book, Context, Data, Line, Receipt } from '../model.ts'
import { changes, plan, planRules, snapshotsKey, type History, type Snapshot } from '../payout/ledger.ts'
import { earliest, receivedCents } from '../payout/received.ts'
import { nonblank, sum, utc } from './filters.ts'

interface Preparation {
  id: string
  partnerId: string
  mode: string
  cutoff: string
  preparedAt: string
  preparedBy: string
  lineCount: number
  receiptCount: number
  batchCount: number
}

export interface ReportContext extends Context {
  preparations?: Map<number, Preparation | null>
  recordedAt?: Map<unknown, string | undefined>
}

// One report checks many preparations against the same receipts.
export const receiptTimes = (book: Book) =>
  new Map((book.extra['payout.receipts'] ?? []).map(row => [row.receiptId, utc(row.recordedAt)]))

// Lines and receipts are appended. A correction can carry the original sale's
// date, so use the counts in the retained revision to date its posting. Never
// use the rows under review to decide which entries the planner should see.
export async function reportContext(db: D1Database, revision: number, book: Book, ctx: Context): Promise<ReportContext> {
  if (!book.batches.some(batch => batch.cents === 0)) return ctx
  // A revision that keeps only its change records the prepared batch and the counts beside it.
  const { results } = await db.prepare(`SELECT preparedBy, preparedAt, json_extract(batch, '$.id') AS id,
    json_extract(batch, '$.partnerId') AS partnerId, json_extract(batch, '$.mode') AS mode,
    json_extract(batch, '$.cutoff') AS cutoff, batchCount, lineCount, receiptCount
    FROM (SELECT actor AS preparedBy, occurred_at AS preparedAt,
        CASE json_type(body) WHEN 'array' THEN json_extract(body, '$[4].batch') ELSE json_extract(body, '$.batches[#-1]') END AS batch,
        CASE json_type(body) WHEN 'array' THEN json_extract(body, '$[4].batches') ELSE json_array_length(body, '$.batches') END AS batchCount,
        CASE json_type(body) WHEN 'array' THEN json_extract(body, '$[4].lines') ELSE json_array_length(body, '$.lines') END AS lineCount,
        CASE json_type(body) WHEN 'array' THEN json_extract(body, '$[4].receipts') ELSE json_array_length(body, '$.receipts') END AS receiptCount
      FROM rattan_revisions WHERE operation='payout.prepare' AND revision<=?)
    WHERE json_extract(batch, '$.cents')=0`).bind(revision).all<Preparation>()
  const preparations = new Map<number, Preparation | null>()
  for (const row of results) {
    const index = row.batchCount - 1
    preparations.set(index, preparations.has(index) ? null : row)
  }
  return { ...ctx, preparations }
}

function snapshotFor(book: Book, batch: Batch) {
  const snapshots = book.extra[snapshotsKey] as (Snapshot & Data)[] | undefined
  const matches = snapshots?.filter(row => row?.batchId === batch.id)
  if (matches?.length !== 1 || book.batches.filter(row => row.id === batch.id).length !== 1) return
  const [snapshot] = matches
  const preparedAt = utc(snapshot.preparedAt)
  const cutoff = utc(batch.cutoff)
  if (!preparedAt || !cutoff || preparedAt < cutoff || !nonblank(snapshot.preparedBy)
    || !Array.isArray(snapshot.rows)) return
  return snapshot
}

function postedAt(book: Book, batch: Batch, snapshot: Snapshot, ctx: ReportContext) {
  const at = utc(snapshot.preparedAt)!
  if (at > utc(ctx.now)!) return
  const index = book.batches.indexOf(batch)
  const records = ctx.recordedAt ?? receiptTimes(book)
  if (ctx.preparations) {
    const saved = ctx.preparations.get(index)
    if (!saved || saved.id !== batch.id || saved.partnerId !== batch.partnerId || saved.mode !== batch.mode
      || saved.cutoff !== batch.cutoff || utc(saved.preparedAt) !== at || saved.preparedBy !== snapshot.preparedBy
      || !Number.isInteger(saved.lineCount) || saved.lineCount > book.lines.length
      || !Number.isInteger(saved.receiptCount) || saved.receiptCount > book.receipts.length) return
    return { index, at, records, lines: book.lines.slice(0, saved.lineCount), receipts: book.receipts.slice(0, saved.receiptCount) }
  }

  // A standalone Book has no revision log. Exclude later occurrences and
  // mapped facts first received after preparation, including backdated returns.
  const mapped = book.extra.billing?.[0]?.mapped as { fact: { id: string }; receivedAt: string }[] | undefined
  const later = new Set(mapped?.filter(row => utc(row.receivedAt)! > at).map(row => row.fact.id))
  const lines = book.lines.filter(line => utc(line.occurredAt)! <= at && !later.has(line.factId))
  const receipts = book.receipts.filter(receipt => (records.get(receipt.id) ?? '') <= at)
  return { index, at, records, lines, receipts }
}

function supportsAllocation(batch: Batch, snapshot: Snapshot, lines: Map<string, Line>, events: Receipt[]) {
  const selected = snapshot.rows.filter(row => row.hold === null)
  return selected.length === batch.lineIds.length && new Set(batch.lineIds).size === selected.length
    && sum(selected.map(row => row.payableCents)) === batch.cents
    && sum(events.map(receivedCents)) <= batch.cents
    && selected.every((row, i) => {
      const line = lines.get(row.lineId)
      return row.lineId === batch.lineIds[i] && line?.partnerId === batch.partnerId
        && line.saleId === row.saleId && line.factId === row.factId && line.termsId === row.termsId
        && line.cents === row.cents && line.basis === row.basis && (batch.paidOutside || utc(line.maturesAt)! <= batch.cutoff)
        && Number.isSafeInteger(row.payableCents) && row.payableCents >= 0
    })
}

// Use only the receipts reconciled through the report cutoff. A preparation
// on its own does not turn a refund into a post-settlement adjustment.
export function paidHistory(book: Book, batch: Batch, lines: Map<string, Line>, receipts: Receipt[]): History | undefined {
  const snapshot = snapshotFor(book, batch)
  if (snapshot && supportsAllocation(batch, snapshot, lines, receipts)) return { batch, snapshot, receipts }
}

function verify(book: Book, batch: Batch, lines: Map<string, Line>, ctx: ReportContext) {
  const snapshot = snapshotFor(book, batch)
  if (!snapshot || snapshot.supersededBy !== null || !snapshot.rows.length) return false
  const posted = postedAt(book, batch, snapshot, ctx)
  if (!posted) return false

  // Only earlier payable batches can consume a line or reserve a collection.
  // Disregard unrelated partners and restore supersession as of preparation.
  const sales = new Set(posted.lines.filter(line => line.partnerId === batch.partnerId && line.mode === batch.mode)
    .map(line => line.saleId))
  const earlier = book.batches.slice(0, posted.index).filter(prior => prior.mode === batch.mode && prior.cents > 0
    && (prior.partnerId === batch.partnerId || prior.lineIds.some(id => {
      const line = lines.get(id)
      return line && sales.has(line.saleId)
    })))
  const history: History[] = []
  const snapshots: Data[] = []
  for (const prior of earlier) {
    const saved = snapshotFor(book, prior)
    const events = posted.receipts.filter(receipt => receipt.batchId === prior.id)
    if (!saved || utc(saved.preparedAt)! > posted.at || !supportsAllocation(prior, saved, lines, events)) return false
    for (const event of events) {
      const recorded = posted.records.get(event.id)
      const occurred = utc(event.occurredAt)
      if (!recorded || !occurred || occurred < earliest(event.status, prior.cutoff, saved.preparedAt) || occurred > recorded || recorded > posted.at
        || !nonblank(event.evidence) || !Number.isSafeInteger(event.cents) || event.cents < 0) return false
    }
    const supersededBy = earlier.some(next => next.id === saved.supersededBy) ? saved.supersededBy : null
    const original = { ...saved, supersededBy }
    snapshots.push(original)
    if (prior.partnerId === batch.partnerId) history.push({ batch: prior, snapshot: original, receipts: events })
  }

  const original = { ...book, lines: posted.lines, batches: earlier, receipts: posted.receipts,
    extra: { [snapshotsKey]: snapshots } }
  return planRules.some(rule => {
    const expected = plan(original, batch, history, rule)
    return expected.length === snapshot.rows.length && expected.every(row =>
      row.hold !== null && row.payableCents === 0 && lines.get(row.lineId)?.partnerId === batch.partnerId)
      && changes(expected, snapshot.rows).length === 0
  })
}

export function verifiedWithholding(book: Book, batch: Batch, lines: Map<string, Line>, ctx: ReportContext) {
  try {
    return verify(book, batch, lines, ctx)
  } catch {
    // Invalid native data can make the planner reject a preparation. Keep
    // this batch visible for resolution and let the rest of the report run.
    return false
  }
}
