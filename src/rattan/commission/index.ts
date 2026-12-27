/**
 * The company can call commission.explain({ saleId: 'sale-1' }),
 * commission.preview({ saleId: 'sale-1' }), commission.reconcile({}).
 * Explain also takes { lineId }. Finance contacts can explain only their own line IDs.
 *
 * Facts carry nonnegative USD cents of eligible collections or adjustments that
 * the source has already verified. For each sale, dispute amounts open a balance,
 * wins release it, and losses convert it to a permanent reduction. A resolution
 * needs a positive amount covered by the open balance. At the same instant, sales
 * precede refunds, openings precede resolutions, and opaque IDs break remaining ties.
 * A resolution at zero is withdrawn and changes nothing.
 *
 * The first positive collection per customer, offering and mode sets the renewal
 * clock. An absent renewal decision inherits that first collection's current
 * entitlement. An explicit exclusion earns zero and a conflicting choice is flagged.
 * A duration includes its end instant, with zero days allowing only the first sale.
 *
 * Compute fees on remaining basis using exact integer arithmetic, rounding half up
 * to a cent, then difference the rounded fees. A full-rule bounty reverses entirely
 * on any reduction in eligible basis. A prorated bounty uses remaining / original.
 * Entries mature at the later of the sale's hold deadline and the source occurrence.
 * Reversals of obsolete amounts retain the maturity of the entry they adjust.
 */

import { isCompany } from '../access.ts'
import { duplicateNotices, refundNotices } from '../billing/duplicates.ts'
import { decide } from '../decision/index.ts'
import { creditExcluded, reconsidered } from '../decision/policy.ts'
import { contested } from '../decision/rivals.ts'
import type { Book, Commands, Data, Line } from '../model.ts'
import { renewalConflict } from './calculation.ts'
import { plan } from './ledger.ts'

const rounding = 'Round the nonnegative fee to the nearest USD cent, half up, before taking signed deltas'

function selector(input: Data, keys: string[]): [string, string] | undefined {
  if (!input || typeof input !== 'object'
    || (Object.getPrototypeOf(input) !== Object.prototype && Object.getPrototypeOf(input) !== null)) {
    throw new Error('Expected a flat input object')
  }
  const supplied = Reflect.ownKeys(input)
  if (supplied.length === 0) return
  const [key] = supplied
  if (supplied.length !== 1 || typeof key !== 'string' || !keys.includes(key)) {
    throw new Error('Unsupported commission input fields')
  }
  const id: unknown = Object.getOwnPropertyDescriptor(input, key)?.value
  if (typeof id !== 'string' || id.length === 0) throw new Error('Expected a nonempty ID')
  return [key, id]
}

function one<T>(records: T[], accepts: (record: T) => boolean): T | null {
  const found = records.filter(accepts)
  return found.length === 1 ? found[0] ?? null : null
}

function explainLine(book: Book, line: Line, partnerView: boolean) {
  const terms = one(book.terms, terms => terms.id === line.termsId)
  const calculation = one(book.extra['commission'] ?? [], record => record.lineId === line.id)
  if (!partnerView) {
    return {
      currency: 'USD', rounding, line, terms, calculation,
      sale: one(book.facts, fact => fact.id === line.saleId && fact.kind === 'sale'),
      fact: one(book.facts, fact => fact.id === line.factId),
      claim: one(book.claims, claim => claim.id === line.claimId),
    }
  }

  const { id, saleId, termsId, mode, basis, cents, occurredAt, maturesAt } = line
  return {
    currency: 'USD', rounding,
    line: { id, saleId, termsId, mode, basis, cents, occurredAt, maturesAt,
      reason: calculation ? line.reason : 'Recorded commission entry' },
    rule: terms && {
      offering: terms.offering, rateBps: terms.rateBps, bounty: terms.bounty,
      bountyRefund: terms.bountyRefund, holdDays: terms.holdDays, renewalDays: terms.renewalDays,
    },
    calculation: calculation && {
      accrualLineId: calculation.accrualLineId,
      priorBasis: calculation.priorBasis, priorCents: calculation.priorCents,
      before: calculation.before, after: calculation.after,
    },
  }
}

// A ruling stands until claim.resolve runs again. A claim recorded later leaves a sale
// that withheld credit looking settled at zero. An exclusion, its withdrawal or a corrected
// amount can also leave a sale or its renewal on the wrong ruling. Name each one here.
function planned(book: Book) {
  const result = plan(book)
  const changed = reconsidered(book)
  for (const { sale, firstSale, decision, renewalDecision } of result.sales.values()) {
    const recorded = sale === firstSale ? decision : renewalDecision
    if (!recorded || ((recorded.claimId !== null || sale !== firstSale) && !changed(sale))) continue
    const due = decide(book, sale.id).claimId
    if (due === recorded.claimId) continue
    const reason = recorded.claimId === null ? 'The recorded decision withholds credit, but an eligible claim is now on file'
      : creditExcluded(book, sale, recorded.claimId) ? 'The credited claim has since been excluded'
        : 'The recorded credit no longer matches the exclusions and amounts on file'
    result.issues.push({ saleId: sale.id, reason: reason + '. Run claim.resolve for this sale, then commission.reconcile' })
  }
  // Nobody earns such a renewal until the company settles the first sale, so the issue says how.
  for (const issue of result.issues) {
    if (issue.reason !== renewalConflict) continue
    const first = result.sales.get(issue.saleId)?.firstSale.id
    issue.reason += `. Nobody earns it yet. Read claim.explain for the first sale, ${first}. To credit the claim under evaluated, run claim.resolve with only that saleId. `
      + 'To keep the claim under current, add claimId and evidenceId, both its ID. Then run claim.resolve for this sale and commission.reconcile'
  }
  return result
}

// The preview can be empty after posting. Review the refunds in the
// calculation, including ones that have already reduced commission.
function reviewRefunds(book: Book, result: ReturnType<typeof planned>, saleId?: string) {
  const refunds = []
  for (const { sale, effects } of result.sales.values()) {
    if (!effects || (saleId !== undefined && sale.id !== saleId)) continue
    for (const { fact } of effects) if (fact.kind === 'refund') refunds.push(fact)
  }
  const { refundNotices: review } = refundNotices(refunds)
  if (!review) return {}

  // A correction leaves the earlier lines in place. Show the signed net
  // already posted separately from what the next reconciliation would add.
  const amounts = new Map<string, { postedCommissionCents: number; pendingCommissionCents: number }>()
  for (const item of review.items) for (const { factId } of item.refunds) {
    amounts.set(factId, { postedCommissionCents: 0, pendingCommissionCents: 0 })
  }
  for (const { factId, cents } of book.lines) {
    const row = amounts.get(factId)
    if (row) row.postedCommissionCents += cents
  }
  for (const { factId, cents } of result.lines) {
    const row = amounts.get(factId)
    if (row) row.pendingCommissionCents += cents
  }
  const items = review.items.map(item => ({
    ...item, refunds: item.refunds.map(row => ({ ...row, ...amounts.get(row.factId) })),
  }))
  return { refundNotices: { ...review, items } }
}

export const commands: Commands = {
  'commission.explain'(book, input, ctx) {
    const partnerView = ctx.role === 'finance' && Boolean(ctx.partnerId)
    if (!isCompany(ctx) && !partnerView) throw new Error('Commission explanation requires company or partner finance access')
    const selected = selector(input, partnerView ? ['lineId'] : ['saleId', 'lineId'])
    if (!selected) throw new Error('A commission saleId or lineId is required')
    const [kind, id] = selected
    if (kind === 'lineId') {
      const line = one(book.lines, line => line.id === id && (!partnerView || line.partnerId === ctx.partnerId))
      if (!line) throw new Error('Commission line not found')
      return explainLine(book, line, partnerView)
    }

    const result = planned(book)
    const assessment = result.sales.get(id)
    const issues = result.issues.filter(issue => issue.saleId === id)
    if (!assessment && issues.length === 0) throw new Error('Commission sale not found')
    return {
      currency: 'USD', rounding,
      sale: assessment?.sale ?? null,
      firstSaleId: assessment?.firstSale.id ?? null,
      decision: assessment?.decision ?? null,
      renewalDecision: assessment?.renewalDecision ?? null,
      claim: assessment?.claim ?? null,
      terms: assessment?.terms ?? null,
      reason: assessment?.reason ?? null,
      facts: [...result.facts.values()].filter(fact => fact.saleId === id),
      lines: book.lines.filter(line => line.saleId === id),
      pending: result.lines.filter(line => line.saleId === id),
      issues,
      ...reviewRefunds(book, result, id),
    }
  },

  'commission.preview'(book, input, ctx) {
    if (!isCompany(ctx)) throw new Error('Commission preview requires company access')
    const id = selector(input, ['saleId'])?.[1]
    const plan = planned(book)
    const lines = plan.lines.filter(line => id === undefined || line.saleId === id)
    return {
      lines, issues: plan.issues.filter(issue => id === undefined || issue.saleId === id),
      ...reviewRefunds(book, plan, id), ...duplicateNotices(book, lines), ...contested(book, lines),
    }
  },

  'commission.reconcile'(book, input, ctx) {
    if (!isCompany(ctx)) throw new Error('Commission reconciliation requires company access')
    selector(input, [])
    const { lines, issues, audit } = planned(book)
    if (lines.length) {
      const records = book.extra['commission'] ?? []
      for (const record of audit) records.push(record)
      book.extra['commission'] = records
      for (const line of lines) book.lines.push(line)
    }
    return { lines, issues, ...duplicateNotices(book, lines), ...contested(book, lines) }
  },
}
