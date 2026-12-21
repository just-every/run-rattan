import { requireCompany } from '../access.ts'
import type { Book, Context, Data } from '../model.ts'
import { referralCohort } from './cohort.ts'
import { nonblank, pageBounds, reportFilters, utc } from './filters.ts'
import { reportLedger } from './ledger.ts'

function cohortWindow(book: Book, input: Data, ctx: Context) {
  requireCompany(ctx)
  const { cohortPage, ...data } = input
  if (!cohortPage || typeof cohortPage !== 'object' || Array.isArray(cohortPage) ||
      Object.keys(cohortPage).some(key => key !== 'limit' && key !== 'offset' && key !== 'continuation')) throw Error('Invalid cohort page')
  const filters = reportFilters(book, data, ctx)
  // A moving clock could change membership or outcomes without an append.
  if (!filters.outcomes || filters.outcomes.outcomesThrough > utc(ctx.now)!) throw Error('Use a fixed past cutoff')
  const { limit, offset } = pageBounds(cohortPage as Data)
  const { continuation } = cohortPage as Data
  if (continuation !== undefined && (!offset || typeof continuation !== 'string' ||
      !/^[0-9a-f-]{36}(?:\.[0-9a-f-]{36}\.[1-9]\d{0,15})?$/.test(continuation))) throw Error('Invalid continuation')
  const previous = typeof continuation === 'string' ? Number(continuation.split('.')[2] ?? 0) : undefined
  return { filters, limit, offset, previous }
}

// Classification precedes the policy decision. Check syntax without revealing
// whether a partner exists. Execution checks the full filters on the bound book.
export function checkCohortInput(book: Book, input: Data, ctx: Context, revision: unknown) {
  const { partnerId, ...window } = input
  if (partnerId !== undefined && !nonblank(partnerId)) throw Error('Invalid partner ID')
  if (revision !== undefined && !Number.isSafeInteger(revision)) throw Error('Invalid company revision')
  const { offset } = cohortWindow(book, window, ctx)
  if (offset && revision === undefined) throw Error('Missing revision')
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
  const { filters, limit, offset, previous } = cohortWindow(book, input, ctx)
  const cohort = referralCohort(book, filters, reportLedger(book, filters, []))!
  const { referrals, groups, coverage, ...summary } = cohort
  const { intervals, excludedReferrals, excludedSales, exceptions, ...counts } = coverage
  const header = {
    ...summary, partnerId: filters.partnerId, groupCount: groups.length,
    coverage: {
      ...counts, intervalCount: intervals.length, excludedReferralCount: excludedReferrals.length,
      ...(excludedSales && { excludedSaleCount: excludedSales.length, exceptionCount: exceptions!.length }),
    },
  }
  const encoder = new TextEncoder()
  // Reserve all pagination fields together so wider offsets never shrink
  // the space available for a single item on a later page.
  // The continuation adds two UUIDs, two separators and at most 16 digits.
  const referenceBytes = ',"continuation":""'.length + 36 * 2 + 2 + 16
  const capacity = 24 * 1024 - 128 - referenceBytes - encoder.encode(JSON.stringify(header)).length
  if (capacity < 0) throw Error('Cohort summary exceeds page size. Withhold results.')
  let remaining = capacity
  // Verify a byte-shortened boundary while counting details, without a
  // second projection or looking up partner membership before policy.
  let previousBytes = 0
  const items = []
  let totalItems = 0
  for (const row of details(cohort)) {
    // Count and check even the rows outside this page. Never issue figures
    // for a cohort whose supporting detail cannot be read to the end.
    const size = encoder.encode(JSON.stringify(row)).length + 1
    if (size > capacity) throw Error('Cohort detail exceeds page size. Withhold results.')
    if (previous !== undefined && totalItems >= previous && totalItems <= offset) {
      previousBytes += size
      const skipped = totalItems < offset && previousBytes > capacity
      const repeated = totalItems === offset && offset - previous < limit && previousBytes <= capacity
      if (skipped || repeated) {
        throw Error('Invalid cohort continuation')
      }
    }
    if (totalItems++ < offset || items.length === limit || remaining < 0) continue
    remaining -= size
    if (remaining >= 0) items.push(row)
  }
  if (offset && offset >= totalItems) throw Error('Offset beyond cohort details')
  const next = offset + items.length
  return { ...header, limit, offset, totalItems, items, nextOffset: next < totalItems ? next : null }
}
