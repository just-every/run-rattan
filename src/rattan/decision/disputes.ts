import { requireCompany } from '../access.ts'
import { utc } from '../billing/input.ts'
import type { Book, Context, Data } from '../model.ts'
import { maxPageSize } from '../report/filters.ts'
import { disputeReference, disputeLink } from '../revision.ts'
import { hasEvidence } from './policy.ts'

// Never let map insertion order select a different subject from claim.explain.
function uniqueById<T extends { id: string }>(rows: T[]) {
  const records = new Map<string, T | null>()
  for (const row of rows) records.set(row.id, records.has(row.id) ? null : row)
  return records
}

// The submission itself has no mode. Join the original canonical sale,
// never an adjustment, another sale, current winner or introduction milestone.
function* challenges(book: Book, now: string) {
  const disputes = book.extra['decision.disputes']
  if (!disputes?.length) return
  const sales = uniqueById(book.facts.filter(f => f.kind === 'sale' && f.id === f.saleId))
  const claims = uniqueById(book.claims)
  for (const [index, row] of disputes.entries()) {
    const { saleId, claimId } = row
    const occurredAt = utc(row.occurredAt)
    if (!hasEvidence(saleId) || !hasEvidence(claimId) || !hasEvidence(row.evidence) ||
        !hasEvidence(row.partnerId) || !hasEvidence(row.actor) || !occurredAt || occurredAt > now) continue
    const sale = sales.get(saleId)
    const claim = claims.get(claimId)
    if (sale?.mode !== 'live' || !claim || claim.partnerId !== row.partnerId ||
        claim.customer !== sale.customer || claim.offering !== sale.offering ||
        !['code', 'link', 'introduction', 'registration'].includes(claim.kind)) continue
    yield { index, saleId, claimId, claimKind: claim.kind, occurredAt }
  }
}

// Only the attributed journal dates a ruling. In particular, a copied
// pre-journal decision can appear in history with no time or actor.
function latestDecisions(book: Book, now: string, sales: Set<string>) {
  const latest = new Map<string, Map<string, string>>()
  for (const row of book.extra.decision ?? []) {
    if (!hasEvidence(row.saleId) || !sales.has(row.saleId)) continue
    const at = utc(row.occurredAt)
    if (!at || at > now || !hasEvidence(row.actor) || !hasEvidence(row.reason) || !Array.isArray(row.considered) ||
        (row.claimId !== null && !row.considered.includes(row.claimId))) continue
    const times = latest.get(row.saleId) ?? new Map<string, string>()
    for (const id of row.considered) {
      if (hasEvidence(id) && at > (times.get(id) ?? '')) times.set(id, at)
    }
    latest.set(row.saleId, times)
  }
  return latest
}

export function disputePage(book: Book, input: Data, ctx: Context) {
  requireCompany(ctx)
  const { limit = 50, offset = 0 } = input
  if (Object.keys(input).some(key => key !== 'limit' && key !== 'offset') ||
      typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > maxPageSize ||
      typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0) throw Error('Invalid dispute page')
  const recorded = [...challenges(book, ctx.now)]
  const latest = latestDecisions(book, ctx.now, new Set(recorded.map(item => item.saleId)))
  const rows = recorded.map(item => {
    const at = latest.get(item.saleId)?.get(item.claimId)
    return { ...item, laterDecisionAt: at && at > item.occurredAt ? at : null }
  })
  rows.sort((a, b) => Number(!!a.laterDecisionAt) - Number(!!b.laterDecisionAt) ||
    a.occurredAt.localeCompare(b.occurredAt) || a.index - b.index)
  const next = offset + limit
  return { asOf: ctx.now, mode: 'live', source: 'decision.disputes', offset, limit,
    nextOffset: next < rows.length ? next : null, items: rows.slice(offset, next) }
}

export async function listDisputes(book: Book, input: Data, ctx: Context) {
  const { items, ...page } = disputePage(book, input, ctx)
  const disputes = await Promise.all(items.map(async item => ({
    disputeRef: await disputeLink(item),
    saleId: await disputeReference(item.saleId),
    claimId: await disputeReference(item.claimId),
    claimKind: item.claimKind, occurredAt: item.occurredAt, laterDecisionAt: item.laterDecisionAt,
  })))
  return { ...page, disputes }
}

// Only claim.explain resolves a link, after its own company check. Never
// reverse a masked ID or treat a position on a changing page as a sale.
export async function disputedSale(book: Book, ref: string, ctx: Context) {
  requireCompany(ctx)
  for (const item of challenges(book, ctx.now)) {
    if (ref.startsWith(item.occurredAt + '/') && ref === await disputeLink(item)) return item.saleId
  }
  throw Error('Dispute not found.')
}
