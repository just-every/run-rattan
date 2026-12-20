import { assess, compare, type Assessment } from '../commission/calculation.ts'
import type { Book, Claim, Fact } from '../model.ts'
import { nonblank, sum, utc, type Filters } from './filters.ts'
import { reportLedger } from './ledger.ts'

export const subject = ({ customer, offering }: Claim | Fact) => JSON.stringify([customer, offering])
export const usd = (row: object) => !('currency' in row) || row.currency === 'USD'

export type Anchor = { sale: Fact; issue?: string }
type Exception = { recordId: string; code: string; saleId?: string }
type Credit = 'first' | 'explicit_repeat' | 'inherited_repeat'

// A company may see pending recognition. A partner can already see explicit
// awards, but a repeat without a decision is private until its source facts
// are linked to their own validated entries.
function partnerLines(book: Book, filters: Filters) {
  if (filters.partnerId === null) return
  const lines = new Map<string, string[]>()
  for (const line of reportLedger(book, filters, []).lineRows) {
    const key = JSON.stringify([line.claimId, line.factId])
    const ids = lines.get(key) ?? []
    ids.push(line.id)
    lines.set(key, ids)
  }
  return (claimId: string, factId: string) => lines.get(JSON.stringify([claimId, factId])) ?? []
}

function payment(row: Assessment, credit: Credit, customerFirst: string | undefined,
  received: Map<string, string>, decided: Map<unknown, string | undefined>, exceptions: Exception[],
  lines: ReturnType<typeof partnerLines>) {
  const { sale, firstSale, effects } = row
  const adjustments = effects!.slice(1).map(({ fact, before, after }) => ({
    factId: fact.id, kind: fact.kind, occurredAt: fact.occurredAt, cents: fact.cents,
    receivedAt: received.get(fact.id) ?? null, basisDeltaCents: after.basis - before.basis,
    ...(lines && { lineIds: lines(row.claim!.id, fact.id) }),
  }))
  // A dispute can also reduce basis to zero. Only succeeded refunds return cash.
  const refunds = sum(adjustments.filter(a => a.kind === 'refund').map(a => a.cents))
  if (refunds > sale.cents) exceptions.push({ recordId: sale.id, code: 'refunds_exceed_collection' })
  const refundedCents = Math.min(refunds, sale.cents)
  const decisionId = credit === 'inherited_repeat' ? firstSale.id : sale.id
  return {
    saleId: sale.id, firstSaleId: firstSale.id, credit, occurredAt: sale.occurredAt,
    receivedAt: received.get(sale.id) ?? null, decidedAt: decided.get(decisionId) ?? null,
    ...(customerFirst && { firstCustomerSaleId: customerFirst }),
    ...(lines && { lineIds: lines(row.claim!.id, sale.id) }),
    collectedCents: sale.cents, refundedCents, afterRefundsCents: sale.cents - refundedCents,
    refundStatus: !refundedCents ? 'none' : refundedCents === sale.cents ? 'full' : 'partial',
    netBasisCents: effects!.at(-1)!.after.basis, adjustments,
  }
}

export type Payment = ReturnType<typeof payment>

function exclusion(row: Assessment, blocked: Map<string, string>) {
  const { sale, firstSale, decision, claim, terms, effects, renewalDecision } = row
  const issue = blocked.get(sale.id)
  if (issue) return issue
  if (!decision) return 'missing_or_ambiguous_first_decision'
  if (decision.claimId === null) return 'unassigned_first_decision'
  const claimedAt = utc(claim?.occurredAt)
  if (!claim || !terms || !nonblank(terms.programme) || !claimedAt
    || claimedAt > utc(firstSale.occurredAt)!) return 'invalid_first_credit'
  if (![claim, terms, decision].every(usd) || (renewalDecision && !usd(renewalDecision))) return 'unsupported_currency'
  if (renewalDecision && renewalDecision.claimId !== claim.id) {
    return renewalDecision.claimId === null ? 'excluded_repeat' : 'conflicting_repeat'
  }
  if (!effects) return 'unresolved_collection'
  if (!effects.length) return 'outside_renewal_term'
}

// Use the same first collection, effective decision, renewal and adjustment
// rules as commission.explain. Never truncate history at the cohort start or
// filter by partner before finding the first collection.
export function recognition(book: Book, filters: Filters, cohort: Set<string>) {
  const company = filters.partnerId === null
  const exceptions: Exception[] = []
  const facts = new Map<string, Fact>()
  const blocked = new Map<string, string>()
  for (const fact of book.facts) {
    if (fact.mode !== filters.mode || !filters.asOf(fact.occurredAt)) continue
    const previous = facts.get(fact.id)
    if (previous) {
      // Native delivery replays already collapse at intake. Duplicate stored
      // IDs have no unique explanation. Keep the anchor but withhold credit.
      blocked.set(previous.saleId, 'duplicate_fact_id')
      blocked.set(fact.saleId, 'duplicate_fact_id')
      exceptions.push({ recordId: fact.id, code: 'duplicate_fact_id' })
      continue
    }
    if (!usd(fact)) blocked.set(fact.saleId, 'unsupported_currency')
    facts.set(fact.id, fact)
  }

  const result = assess({ ...book, facts: [...facts.values()] })
  const lines = partnerLines(book, filters)
  for (const issue of result.issues) {
    if (issue.factId) exceptions.push({ recordId: issue.factId, saleId: issue.saleId, code: 'invalid_fact' })
  }
  const received = new Map<string, string>()
  // Several mapped sources may confirm one fact. Use the earliest receipt.
  // Do not guess at a receipt time for Stripe projections or historical closes.
  const mapped = book.extra.billing?.[0]?.mapped
  if (company && Array.isArray(mapped)) {
    const pending = new Set<string>()
    for (const { fact, receivedAt } of mapped) {
      if (fact.mode !== filters.mode || !filters.asOf(fact.occurredAt)) continue
      const at = utc(receivedAt)
      if (at && (!received.has(fact.id) || at < received.get(fact.id)!)) received.set(fact.id, at)
      if (!facts.has(fact.id) && !pending.has(fact.id)) {
        exceptions.push({ recordId: fact.id, saleId: fact.saleId, code: 'unprojected_fact' })
        pending.add(fact.id)
      }
    }
  }
  const decided = new Map((company ? book.extra.decision ?? [] : []).map(d => [d.saleId, utc(d.occurredAt)]))
  const ordered = [...result.sales.values()].filter(row => row.sale.cents > 0)
    .sort((a, b) => Date.parse(a.sale.occurredAt) - Date.parse(b.sale.occurredAt) || compare(a.sale.id, b.sale.id))
  const firstByCustomer = new Map<string, string>()
  const anchors = new Map<string, Anchor>()
  const payments = new Map<string, Payment[]>()
  const excludedSales = []
  for (const row of ordered) {
    const { sale, firstSale, claim } = row
    if (!firstByCustomer.has(sale.customer)) firstByCustomer.set(sale.customer, sale.id)
    const issue = exclusion(row, blocked)
    const key = subject(sale)
    if (sale === firstSale) anchors.set(key, { sale, issue })
    const code = issue ?? anchors.get(key)?.issue
    if (code || !claim || !cohort.has(claim.id)) {
      if (company) excludedSales.push({
        saleId: sale.id, firstSaleId: firstSale.id, occurredAt: sale.occurredAt, code: code ?? 'outside_cohort',
      })
      continue
    }
    const credit = sale === firstSale ? 'first' : row.renewalDecision ? 'explicit_repeat' : 'inherited_repeat'
    if (lines && credit === 'inherited_repeat' && row.effects!.some(({ fact }) => !lines(claim.id, fact.id).length)) continue
    const list = payments.get(claim.id) ?? []
    list.push(payment(row, credit, company ? firstByCustomer.get(sale.customer) : undefined, received, decided, exceptions, lines))
    payments.set(claim.id, list)
  }
  return { anchors, payments, facts: result.facts, excludedSales, exceptions, observedSales: ordered.length }
}
