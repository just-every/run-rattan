/** Opening statements for a carried programme: paid history, and balances the incumbent still pays. */
import type { Batch, Book, Context, Line, Receipt } from '../model.ts'
import { plan, snapshotsKey, sum, type Row, type Scope } from '../payout/ledger.ts'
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
function allocate(book: Book, lines: Line[], scope: Scope) {
  const rows = plan({ ...book, lines, batches: [], receipts: [] }, scope, [])
  return { rows, cents: sum(rows.map(row => row.payableCents)), lineIds: rows.filter(row => row.hold === null).map(row => row.lineId) }
}

/** One settled statement for each payment a partner already received. */
export function settlePaid(book: Book, move: Move, { lines, facts, entries }: Opening, ctx: Context, problems: string[]) {
  const payments = new Map<string, { partnerId: string; at: string; cents: number; evidence: string; sales: Set<string>; refunds: Set<string> }>()
  // A refund the old tool took off a later payment belongs to that one, not to the payment of its own sale.
  const takenOff = new Set<string>()
  for (const row of move.rows.settlements) {
    const entry = entries.get(row.entryId)!
    const saleId = entry.factId && facts.get(entry.factId)!.saleId
    if (row.status !== 'settled' || !saleId || !lines.some(line => line.saleId === saleId)) continue
    const key = JSON.stringify([entry.partnerId, row.occurredAt])
    const payment = payments.get(key) ?? { partnerId: entry.partnerId, at: row.occurredAt, cents: 0, evidence: row.evidence, sales: new Set(), refunds: new Set() }
    payment.cents += row.cents
    if (row.cents < 0) { payment.refunds.add(entry.factId!); takenOff.add(entry.factId!) }
    else payment.sales.add(saleId)
    payments.set(key, payment)
  }
  for (const { partnerId, at, cents, evidence, sales, refunds } of [...payments.values()].sort((a, b) => a.at < b.at ? -1 : Number(a.at !== b.at))) {
    const covered = lines.filter(line => line.partnerId === partnerId && (refunds.has(line.factId) ||
      sales.has(line.saleId) && line.occurredAt <= at && !takenOff.has(line.factId)))
    // The money has gone out, so a payment under the minimum still counts as paid.
    const scope = { partnerId, mode: 'live', cutoff: at, paidBySource: true } as const
    const paid = allocate(book, covered, scope)
    if (paid.cents !== cents) {
      problems.push(`payment to ${partnerId} on ${at} was ${cents} cents at the source and its sales explain ${paid.cents}`)
      continue
    }
    const id = `${move.id}/paid/${partnerId}/${at}`
    post(book, { id, ...scope, lineIds: paid.lineIds, cents }, paid.rows,
      { status: 'settled', cents, evidence: `${evidence} (${id})`, occurredAt: at }, ctx)
  }
}

/**
 * Reserve what the incumbent still pays. Record its observed result with
 * payout.record_receipts: settled closes it, failed returns it to Rattan.
 */
export function reserveIncumbent(book: Book, move: Move, { lines }: Opening, dueThere: Map<string, number>, ctx: Context, problems: string[]) {
  const reserved = []
  for (const { partnerId, dueCents, owner, evidence } of move.funding) {
    if (owner !== 'incumbent' || dueCents <= 0) continue
    const paid = new Set(book.batches.filter(batch => batch.partnerId === partnerId && batch.mode === 'live').flatMap(batch => batch.lineIds))
    // Only what was due there. A refund still in its hold does not stop a payment the incumbent already prepared.
    // Its last run already names a whole balance, however small. What is left of a split balance still has to reach the minimum.
    const scope: Scope = { partnerId, mode: 'live', cutoff: move.cutoff, ...(dueThere.has(partnerId) ? {} : { paidBySource: true }) }
    const open = allocate(book, lines.filter(line => line.partnerId === partnerId && !paid.has(line.id) && line.maturesAt <= move.cutoff), scope)
    const carried = dueCents - (dueThere.get(partnerId) ?? 0)
    if (carried === 0) continue
    // The incumbent pays the whole balance it was given. Reserve every cent of it or stop.
    if (open.cents !== carried) {
      problems.push(dueThere.has(partnerId) ? `partner ${partnerId} leaves part of its balance at the source and brings ${carried} cents, of which ${open.cents} can be reserved for the incumbent. Leave its other claims behind too, or bring them all`
        : `partner ${partnerId} has ${dueCents} cents due at the source, of which ${open.cents} can be reserved for the incumbent`)
      continue
    }
    const id = `${move.id}/incumbent/${partnerId}`
    const reference = `${evidence} (${id})`
    post(book, { id, ...scope, lineIds: open.lineIds, cents: open.cents }, open.rows,
      { status: 'submitted', cents: open.cents, evidence: reference, occurredAt: move.observedAt }, ctx)
    reserved.push({ partnerId, batchId: id, cents: open.cents, evidence: reference })
  }
  return reserved
}
