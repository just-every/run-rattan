/** Opening statements for a carried programme: paid history, and balances the incumbent still pays. */
import type { Batch, Book, Context, Line, Receipt } from '../model.ts'
import { plan, snapshotsKey, sum, type Row } from '../payout/ledger.ts'
import type { Move } from './carry.ts'
import type { Entry, ImportedFact } from './rows.ts'

export interface Opening { lines: Line[]; facts: Map<string, ImportedFact>; entries: Map<string, Entry> }

function post(book: Book, batch: Batch, rows: Row[], receipt: Omit<Receipt, 'id' | 'batchId'>, ctx: Context) {
  const id = `${batch.id}/receipt`
  book.batches.push(batch)
  book.receipts.push({ id, batchId: batch.id, ...receipt })
  ;(book.extra[snapshotsKey] ??= []).push({ batchId: batch.id, preparedAt: batch.cutoff, preparedBy: ctx.actor, rows, supersededBy: null })
  ;(book.extra['payout.receipts'] ??= []).push({ receiptId: id, recordedAt: ctx.now, recordedBy: ctx.actor, feeCents: null })
}

// Allocate with the native payout rules over just the named lines.
function allocate(book: Book, lines: Line[], partnerId: string, cutoff: string) {
  const rows = plan({ ...book, lines, batches: [], receipts: [] }, { partnerId, mode: 'live', cutoff }, [])
  return { rows, cents: sum(rows.map(row => row.payableCents)), lineIds: rows.filter(row => row.hold === null).map(row => row.lineId) }
}

/** One settled statement for each payment a partner already received. */
export function settlePaid(book: Book, move: Move, { lines, facts, entries }: Opening, ctx: Context, problems: string[]) {
  const payments = new Map<string, { partnerId: string; at: string; cents: number; evidence: string; sales: Set<string> }>()
  for (const row of move.rows.settlements) {
    const entry = entries.get(row.entryId)!
    const saleId = entry.factId && facts.get(entry.factId)!.saleId
    if (row.status !== 'settled' || !saleId || !lines.some(line => line.saleId === saleId)) continue
    const key = JSON.stringify([entry.partnerId, row.occurredAt])
    const payment = payments.get(key) ?? { partnerId: entry.partnerId, at: row.occurredAt, cents: 0, evidence: row.evidence, sales: new Set() }
    payment.cents += row.cents
    payment.sales.add(saleId)
    payments.set(key, payment)
  }
  for (const { partnerId, at, cents, evidence, sales } of [...payments.values()].sort((a, b) => a.at < b.at ? -1 : Number(a.at !== b.at))) {
    const covered = lines.filter(line => line.partnerId === partnerId && sales.has(line.saleId) && line.occurredAt <= at)
    const paid = allocate(book, covered, partnerId, at)
    if (paid.cents !== cents) {
      problems.push(`payment to ${partnerId} on ${at} was ${cents} cents at the source and its sales explain ${paid.cents}`)
      continue
    }
    const id = `${move.id}/paid/${partnerId}/${at}`
    post(book, { id, partnerId, mode: 'live', lineIds: paid.lineIds, cents, cutoff: at }, paid.rows,
      { status: 'settled', cents, evidence: `${evidence} (${id})`, occurredAt: at }, ctx)
  }
}

/**
 * Reserve what the incumbent still pays. Record its observed result with
 * payout.record_receipts: settled closes it, failed returns it to Rattan.
 */
export function reserveIncumbent(book: Book, move: Move, { lines }: Opening, left: Set<string>, ctx: Context, problems: string[]) {
  const reserved = []
  for (const { partnerId, dueCents, owner, evidence } of move.funding) {
    if (owner !== 'incumbent' || dueCents <= 0) continue
    const paid = new Set(book.batches.filter(batch => batch.partnerId === partnerId && batch.mode === 'live').flatMap(batch => batch.lineIds))
    // Only what was due there. A refund still in its hold does not stop a payment the incumbent already prepared.
    const open = allocate(book, lines.filter(line => line.partnerId === partnerId && !paid.has(line.id) && line.maturesAt <= move.cutoff), partnerId, move.cutoff)
    if (open.cents <= 0) {
      if (left.has(partnerId)) continue
      problems.push(`partner ${partnerId} is below the payout minimum, so the incumbent will not pay its ${dueCents} cents. Give that balance to rattan, which keeps it until it reaches the minimum`)
      continue
    }
    const id = `${move.id}/incumbent/${partnerId}`
    const reference = `${evidence} (${id})`
    post(book, { id, partnerId, mode: 'live', lineIds: open.lineIds, cents: open.cents, cutoff: move.cutoff }, open.rows,
      { status: 'submitted', cents: open.cents, evidence: reference, occurredAt: move.observedAt }, ctx)
    reserved.push({ partnerId, batchId: id, cents: open.cents, evidence: reference })
  }
  return reserved
}
