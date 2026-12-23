import type { Batch, Book, Line, Receipt } from '../model.ts'
import { receivedCents } from './received.ts'

type Hold = 'immature' | 'after-cutoff' | 'missing-terms' | 'missing-source' |
  'changed-scope' | 'collection-reserved' | 'pending-offset' | 'nonpositive-balance' | 'below-minimum'

export interface Row {
  lineId: string
  saleId: string
  factId: string
  termsId: string
  basis: number
  cents: number
  remainingCents: number
  occurredAt: string
  maturesAt: string
  reason: string
  factKind: Book['facts'][number]['kind'] | null
  sourceEvidence: string | null
  minimumCents: number | null
  hold: Hold | null
  payableCents: number
}

export interface Snapshot {
  batchId: string
  preparedAt: string
  preparedBy: string
  rows: Row[]
  supersededBy: string | null
}

export const snapshotsKey = 'payout.batches'

export interface History {
  batch: Batch
  snapshot: Snapshot
  receipts: Receipt[]
}

export function cents(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`${label} must be safe integer cents`)
  }
  return value === 0 ? 0 : value
}

export function sum(values: Iterable<number>): number {
  let total = 0
  for (const value of values) total = cents(total + value, 'Payout total')
  return total
}

export function utc(value: unknown, label: string): string {
  if (typeof value === 'string') {
    const parts = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?Z)?$/.exec(value)
    if (parts && parts[0] === value) {
      const iso = `${parts[1]}T${parts[2] ?? '00:00:00'}.${(parts[3] ?? '').padEnd(3, '0')}Z`
      const parsed = new Date(iso)
      if (Number.isFinite(parsed.getTime()) && parsed.toISOString() === iso) return iso
    }
  }
  throw new Error(`${label} must be an ISO UTC date or timestamp`)
}

export function inFlight(receipt: Receipt): boolean {
  return receipt.status === 'submitted' || receipt.status === 'unknown'
}

export function receiptTotal(receipts: Receipt[]): number {
  return sum(receipts.map(receivedCents))
}

export function progress({ batch, receipts }: History) {
  const last = receipts.reduce<Receipt | undefined>((latest, receipt) =>
    !latest || receipt.occurredAt >= latest.occurredAt ? receipt : latest, undefined)
  const settledCents = receiptTotal(receipts)
  const outstandingCents = batch.cents - settledCents
  const attempt = last ? receipts.filter(row => row.evidence === last.evidence) : []
  const reports = attempt.filter(inFlight)
  const declaredCents = reports.find(row => row.cents > 0)?.cents
  const attemptSettledCents = receiptTotal(attempt)
  const attemptRemainingCents = declaredCents === undefined ? outstandingCents : declaredCents - attemptSettledCents
  const report = reports.at(-1)
  const pending = report !== undefined && last?.status !== 'failed' && last?.status !== 'returned' && attemptRemainingCents > 0
  const status = pending ? report.status : last?.status ?? 'prepared'
  return { last, status, settledCents, outstandingCents, pending, declaredCents, attemptSettledCents, attemptRemainingCents }
}

export function allocations(rows: Row[], settledCents: number) {
  let unallocated = settledCents
  return rows.filter(row => row.hold === null).map(row => {
    const settled = Math.min(row.payableCents, unallocated)
    unallocated -= settled
    const offset = row.remainingCents > 0 ? row.remainingCents - row.payableCents : row.remainingCents
    return { row, settled, appliedOffset: settledCents > 0 ? offset : 0 }
  })
}

function usedAmounts(history: History[]): Map<string, number> {
  const used = new Map<string, number>()
  for (const item of history) {
    const { settledCents } = progress(item)
    if (settledCents === 0) continue
    for (const { row, settled, appliedOffset } of allocations(item.snapshot.rows, settledCents)) {
      used.set(row.lineId, sum([used.get(row.lineId) ?? 0, appliedOffset, settled]))
    }
  }
  return used
}

export type Scope = Pick<Batch, 'partnerId' | 'mode' | 'cutoff' | 'paidBySource' | 'paidOutside'>

function rowFor(
  line: Line, scope: Scope, facts: Map<string, Book['facts'][number]>,
  terms: Map<string, Book['terms'][number]>, used: number, changedScope: boolean,
): Row {
  const amount = cents(line.cents, 'Commission amount')
  if ((used > 0 && amount < used) || (used < 0 && amount > used)) {
    throw new Error(`Commission ${line.id} changed a reconciled amount. Record a linked adjustment.`)
  }
  const remainingCents = cents(amount - used, 'Remaining commission')
  const occurredAt = utc(line.occurredAt, 'Commission occurrence')
  const maturesAt = utc(line.maturesAt, 'Commission maturity')
  const term = terms.get(line.termsId)
  const minimumCents = term ? cents(term.minimum, 'Terms minimum') : null
  if (minimumCents !== null && minimumCents < 0) throw new Error('Terms minimum must be nonnegative')
  const fact = facts.get(line.factId)
  const sale = facts.get(line.saleId)
  const sourced = fact && fact.saleId === line.saleId && fact.mode === line.mode &&
    sale?.kind === 'sale' && sale.saleId === line.saleId && sale.mode === line.mode &&
    typeof fact.evidence === 'string' && fact.evidence.trim() &&
    typeof sale.evidence === 'string' && sale.evidence.trim() ? fact : null

  let hold: Hold | null = null
  if (changedScope) hold = 'changed-scope'
  else if (occurredAt > scope.cutoff) hold = 'after-cutoff'
  else if (maturesAt > scope.cutoff && !scope.paidOutside) hold = 'immature'
  else if (minimumCents === null) hold = 'missing-terms'
  else if (!sourced) hold = 'missing-source'

  return {
    lineId: line.id, saleId: line.saleId, factId: line.factId, termsId: line.termsId,
    basis: cents(line.basis, 'Commission basis'), cents: amount, remainingCents,
    occurredAt, maturesAt, reason: line.reason, factKind: sourced?.kind ?? null,
    sourceEvidence: sourced?.evidence ?? null, minimumCents, hold, payableCents: 0,
  }
}

// A credit correction replaces commission line IDs. Reservation follows the
// canonical sale across partners, with test and shadow kept in their own modes.
// It ends once a later payout took the whole share back from the partner who was paid (not lasting).
function reservedCollections(book: Book, scope: Scope, lasting: boolean): Set<string> {
  const foreign = new Set<string>(), kept = new Map<string, { saleId: string; paid: boolean; cents: number }>()
  const snapshots = new Map((book.extra[snapshotsKey] as (Snapshot & Record<string, unknown>)[] | undefined ?? [])
    .map(snapshot => [snapshot.batchId, snapshot]))
  const saleByLine = new Map(book.lines.map(line => [line.id, line.saleId]))
  for (const batch of book.batches) {
    if (batch.mode !== scope.mode || batch.partnerId === scope.partnerId || batch.cents <= 0) continue
    const snapshot = snapshots.get(batch.id)
    if (!snapshot) {
      for (const lineId of batch.lineIds) {
        const saleId = saleByLine.get(lineId)
        if (saleId) foreign.add(saleId)
      }
      continue
    }
    const receipts = book.receipts.filter(receipt => receipt.batchId === batch.id)
    const state = progress({ batch, snapshot, receipts })
    const unresolved = !snapshot.supersededBy && state.outstandingCents > 0 && state.last?.status !== 'failed'
    for (const { row, settled, appliedOffset } of allocations(snapshot.rows, state.settledCents)) {
      if (unresolved && row.payableCents > 0) foreign.add(row.saleId)
      const key = JSON.stringify([batch.partnerId, row.saleId]), share = kept.get(key) ?? { saleId: row.saleId, paid: false, cents: 0 }
      kept.set(key, { ...share, paid: share.paid || settled > 0, cents: sum([share.cents, settled, appliedOffset]) })
    }
  }
  for (const { saleId, paid, cents } of kept.values()) if (paid && (lasting || cents > 0)) foreign.add(saleId)
  return foreign
}

// A statement keeps the rules it was prepared under, so that it can still be checked. 'lasting-reserve' is the rule
// up to v0.1.34: a reserve never ended, and held a share back without what was taken off it.
export const planRules = ['current', 'lasting-reserve', 'every-refund'] as const
export type PlanRule = typeof planRules[number]

// What a partner earned on a reserved sale waits as a whole, so a share taken away again costs it nothing on other
// sales. Where more is taken off than was earned, it was paid for that sale itself and the difference comes off.
function reserve(rows: Row[], reserved: Set<string>, heldBySale: Map<string, number>) {
  const net = new Map<string, number>(), open = rows.filter(row => row.hold === null && reserved.has(row.saleId))
  for (const row of open) net.set(row.saleId, sum([net.get(row.saleId) ?? 0, row.remainingCents]))
  // A refund keeps the label it had up to v0.1.34, so that version can check such a statement too.
  for (const row of open) if (net.get(row.saleId)! >= 0) row.hold = row.remainingCents > 0 ? 'collection-reserved' : 'nonpositive-balance'
  for (const [saleId, cents] of net) if (cents >= 0) heldBySale.set(saleId, sum([heldBySale.get(saleId) ?? 0, cents]))
}

// A refund still in its hold takes back a commission that is held too. It stops
// the rest of the balance only when that sale's own held commission cannot cover it.
// Closes prepared before this rule withheld for any held refund ('every-refund').
export function plan(book: Book, scope: Scope, history: History[], rule: PlanRule = 'current'): Row[] {
  const heldBySale = new Map<string, number>(), lasting = rule !== 'current'
  const used = usedAmounts(history)
  const reserved = reservedCollections(book, scope, lasting)
  const terms = new Map(book.terms.map(term => [term.id, term]))
  const facts = new Map(book.facts.map(fact => [fact.id, fact]))
  const otherScopeIds = new Set(book.batches
    .filter(batch => batch.partnerId !== scope.partnerId || batch.mode !== scope.mode)
    .flatMap(batch => batch.lineIds))
  const ids = new Set<string>()
  const rows: Row[] = []

  for (const line of book.lines) {
    if (line.partnerId !== scope.partnerId || line.mode !== scope.mode) continue
    if (ids.has(line.id)) throw new Error(`Duplicate commission line ${line.id}`)
    ids.add(line.id)
    const row = rowFor(line, scope, facts, terms, used.get(line.id) ?? 0, otherScopeIds.has(line.id))
    if (row.hold === 'immature' || row.hold === 'after-cutoff' || row.hold !== null && row.remainingCents < 0) {
      heldBySale.set(row.saleId, sum([heldBySale.get(row.saleId) ?? 0, row.remainingCents]))
    }
    if (row.remainingCents === 0 || (row.hold === 'after-cutoff' && row.remainingCents > 0)) continue
    if (lasting && row.hold === null && row.remainingCents > 0 && reserved.has(row.saleId)) row.hold = 'collection-reserved'
    rows.push(row)
  }
  if (!lasting) reserve(rows, reserved, heldBySale)

  rows.sort((a, b) => a.occurredAt < b.occurredAt ? -1 : a.occurredAt > b.occurredAt ? 1 :
    a.lineId < b.lineId ? -1 : a.lineId > b.lineId ? 1 : 0)
  const eligible = rows.filter(row => row.hold === null)
  const gross = sum(eligible.filter(row => row.remainingCents > 0).map(row => row.remainingCents))
  let offset = sum(eligible.filter(row => row.remainingCents < 0).map(row => -row.remainingCents))
  const net = gross - offset
  const minimum = scope.paidBySource || scope.paidOutside ? 0 : eligible.reduce((max, row) => Math.max(max, row.minimumCents ?? 0), 0)
  const pendingOffset = rows.some(row => row.hold !== null && row.remainingCents < 0 &&
    (rule === 'every-refund' || heldBySale.get(row.saleId)! < 0))

  for (const row of eligible) {
    if (pendingOffset) row.hold = 'pending-offset'
    else if (net <= 0) row.hold = 'nonpositive-balance'
    else if (net < minimum) row.hold = 'below-minimum'
    else if (row.remainingCents > 0) {
      const applied = Math.min(offset, row.remainingCents)
      row.payableCents = row.remainingCents - applied
      offset -= applied
    }
  }
  return rows
}

export function changes(before: Row[], after: Row[]) {
  const old = new Map(before.map(row => [row.lineId, row]))
  const current = new Map(after.map(row => [row.lineId, row]))
  return [...new Set([...old.keys(), ...current.keys()])].flatMap(lineId => {
    const from = old.get(lineId)
    const to = current.get(lineId)
    if (from && to && (Object.keys(from) as (keyof Row)[]).every(key => from[key] === to[key])) {
      return []
    }
    return [{ lineId, before: from ?? null, after: to ?? null }]
  })
}

export function hasPayableChanges(differences: ReturnType<typeof changes>): boolean {
  return differences.some(({ before, after }) => before?.hold === null || after?.hold === null)
}
