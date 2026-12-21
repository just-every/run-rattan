import { requireCompany } from '../access.ts'
import type { Book, Context, Data } from '../model.ts'
import { referralCohort } from './cohort.ts'
import { pageBounds, reportFilters, utc } from './filters.ts'
import { reportLedger } from './ledger.ts'

export function cohortWindow(book: Book, input: Data, ctx: Context) {
  requireCompany(ctx)
  const { cohortPage, ...data } = input
  if (!cohortPage || typeof cohortPage !== 'object' || Array.isArray(cohortPage) ||
      Object.keys(cohortPage).some(key => key !== 'limit' && key !== 'offset')) throw Error('Invalid cohort page')
  const filters = reportFilters(book, data, ctx)
  // A moving clock could change membership or outcomes without an append.
  if (!filters.outcomes || filters.outcomes.outcomesThrough > utc(ctx.now)!) throw Error('Use a fixed past cutoff')
  return { filters, ...pageBounds(cohortPage as Data) }
}

type Cohort = NonNullable<ReturnType<typeof referralCohort>>

// Keep the full report's order. One referral can have arbitrarily many
// payments, adjustments, posting references and milestones.
function* details({ referrals, groups, coverage }: Cohort) {
  for (const { milestones, payments, ...referral } of referrals) {
    const { claimId } = referral
    yield { type: 'referral', ...referral, milestoneCount: milestones.length, paymentCount: payments.length }
    for (const milestone of milestones) yield { type: 'milestone', claimId, ...milestone }
    for (const { adjustments, lineIds, ...payment } of payments) {
      const { saleId } = payment
      yield { type: 'payment', claimId, ...payment, adjustmentCount: adjustments.length }
      for (const lineId of lineIds ?? []) yield { type: 'line', claimId, saleId, factId: saleId, lineId }
      for (const { lineIds, ...adjustment } of adjustments) {
        yield { type: 'adjustment', claimId, saleId, ...adjustment }
        for (const lineId of lineIds ?? []) yield { type: 'line', claimId, saleId, factId: adjustment.factId, lineId }
      }
    }
  }
  for (const group of groups) yield { type: 'group', ...group }
  for (const row of coverage.intervals) yield { type: 'interval', ...row }
  for (const row of coverage.excludedReferrals) yield { type: 'excludedReferral', ...row }
  for (const row of coverage.excludedSales ?? []) yield { type: 'excludedSale', ...row }
  for (const row of coverage.exceptions ?? []) yield { type: 'exception', ...row }
}

export function cohortPage(book: Book, input: Data, ctx: Context) {
  const { filters, limit, offset } = cohortWindow(book, input, ctx)
  const cohort = referralCohort(book, filters, reportLedger(book, filters, []))!
  const { referrals, groups, coverage, ...summary } = cohort
  const { intervals, excludedReferrals, excludedSales, exceptions, ...counts } = coverage
  const header = {
    ...summary, partnerId: filters.partnerId, groupCount: groups.length,
    coverage: {
      ...counts, intervalCount: intervals.length, excludedReferralCount: excludedReferrals.length,
      ...(excludedSales && { excludedSaleCount: excludedSales.length, exceptionCount: exceptions!.length }),
    },
    limit, offset,
  }
  const encoder = new TextEncoder()
  // Reserve room for pagination metadata and array delimiters.
  let remaining = 24 * 1024 - 128 - encoder.encode(JSON.stringify(header)).length
  if (remaining < 0) throw Error('Cohort summary exceeds page size. Withhold results.')
  const items = []
  let totalItems = 0
  for (const row of details(cohort)) {
    if (totalItems++ < offset || items.length === limit || remaining < 0) continue
    remaining -= encoder.encode(JSON.stringify(row)).length + 1
    if (remaining >= 0) items.push(row)
  }
  if (offset > totalItems) throw Error('Offset beyond cohort details')
  if (!items.length && offset < totalItems) throw Error('Cohort detail exceeds page size. Withhold results.')
  const next = offset + items.length
  return { ...header, totalItems, items, nextOffset: next < totalItems ? next : null }
}
