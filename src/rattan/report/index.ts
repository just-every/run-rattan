/**
 * PARTNER-011. Example input for report.run or report.export:
 * { partnerId: 'agency-42', mode: 'live', start: '2026-01-01', end: '2026-01-31' }
 *
 * Both bounds are inclusive and end is capped at Context.now. Dates without
 * times cover the whole UTC day. Mode defaults to live. Period flows use each
 * row's occurrence time. Commission lines and receipts include earlier rows
 * flagged inPeriod: false to support the balances at cutoff.
 * pendingCents is signed. Owed and credit balances exclude deductions
 * awaiting manual review and are summed separately across partners. Owed
 * includes held earnings. Matured outstanding also excludes those deductions.
 * manualReviewCents is still withheld. appliedManualReviewCents was
 * already deducted from a settled batch and needs separate reconciliation.
 * It neither reopens the payment nor authorises another deduction.
 * Only a current payout can show availability.
 * With both bounds, add outcomesThrough to follow the named referral cohort
 * through a separate inclusive cutoff. This leaves period counts intact and
 * omits free text from the entire response.
 *
 * Optional book.extra.report observations are recorded by trusted ingest.
 * Each has { type, id, mode, occurredAt, evidence, partnerId }. The type is
 * 'click', 'stage' (add claimId and stage), 'influence' (add claimId and
 * saleId), or 'coverage' (add source, start, end; partnerId may be omitted
 * for a company-wide manifest). Claim stages are acknowledged, qualified,
 * declined, linked, won, lost, or expired. Sources are clicks, claims,
 * stages, billing, commission, settlement, or influence. Coverage observations
 * describe observed intervals. Use stable observation and receipt IDs.
 *
 * Claims have no mode in the model. Effective decisions use the last stored
 * decision per sale, since decisions are undated. Net eligible revenue uses
 * signed basis deltas linked to the effective claim. Actual settlement is
 * reported at the batch level. Partial receipts do not identify paid lines.
 * An observed influence amount uses the collected sale's period and is separate
 * from eligible attributed basis. Held amounts follow each line's maturity
 * date. Unposted source adjustments surface as exceptions. Missing coverage
 * intervals leave feed completeness unknown.
 */
import { isCompany } from '../access.ts'
import { refundNotices } from '../billing/duplicates.ts'
import type { Book, Commands, Context, Data, Fact } from '../model.ts'
import { adjustmentRule } from '../payout/ledger.ts'
import { referralCohort } from './cohort.ts'
import { csvReport } from './csv.ts'
import { reportFilters, sum } from './filters.ts'
import { reportLedger } from './ledger.ts'
import { observations } from './observations.ts'
import { recruitment } from './recruitment.ts'
import { pipeline } from './pipeline.ts'
import { settlements } from './settlements.ts'
import type { ReportException } from './settlements.ts'

function basisTotals(sales: ReturnType<typeof reportLedger>['sales']) {
  return {
    saleCount: sales.filter(row => row.saleInPeriod).length,
    collectedCents: sum(sales.filter(row => row.saleInPeriod).map(row => row.collectedCents)),
    grossBasisCents: sum(sales.map(row => row.grossBasisCents)),
    basisAdjustmentsCents: sum(sales.map(row => row.basisAdjustmentsCents)),
    netBasisCents: sum(sales.map(row => row.netBasisCents)),
  }
}

function commissionTotals(lines: ReturnType<typeof reportLedger>['lineRows']) {
  return {
    grossCommissionCents: sum(lines.map(row => row.grossCommissionCents)),
    commissionAdjustmentsCents: sum(lines.map(row => row.commissionAdjustmentsCents)),
    netCommissionCents: sum(lines.map(row => row.commissionCents)),
  }
}

function receiptTotals(receipts: ReturnType<typeof settlements>['receipts']) {
  return {
    recordedSettledCents: sum(receipts.map(row => row.recordedSettledCents)),
    settledCents: sum(receipts.map(row => row.reconciledSettledCents)),
  }
}

function balanceTotals(
  lines: ReturnType<typeof reportLedger>['lineRows'],
  reviews: ReturnType<typeof settlements>['reviews'],
  applied: ReturnType<typeof settlements>['applied'],
  receipts: ReturnType<typeof settlements>['receipts'],
) {
  const heldCents = sum(lines.filter(row => row.maturity === 'held').map(row => row.commissionCents))
  const matured = lines.filter(row => row.maturity === 'matured')
  const maturedCents = sum(matured.map(row => row.commissionCents))
  const maturedReview = sum(matured.map(row => reviews.get(row.id) ?? 0))
  const { recordedSettledCents, settledCents } = receiptTotals(receipts)
  return {
    heldCents, maturedCents, recordedSettledCents, settledCents,
    manualReviewCents: sum(lines.map(row => reviews.get(row.id) ?? 0)),
    appliedManualReviewCents: sum(lines.map(row => applied.get(row.id)?.cents ?? 0)),
    pendingCents: sum([heldCents, maturedCents, -settledCents]),
    maturedOutstandingCents: sum([maturedCents, -settledCents, maturedReview]),
  }
}

function groupBy<T, K>(rows: T[], key: (row: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>()
  for (const row of rows) {
    const id = key(row)
    const group = groups.get(id)
    if (group) group.push(row)
    else groups.set(id, [row])
  }
  return groups
}

type VisibleRefund = Pick<Fact, 'id' | 'saleId' | 'mode' | 'cents' | 'occurredAt'>

// A partner filter withholds references even from the company. List repeated
// amounts from the visible activity alone, independently of any timing notices.
function referenceReview(refunds: VisibleRefund[], periodLines: ReturnType<typeof reportLedger>['lineRows']) {
  const groups = groupBy(refunds, row => JSON.stringify([row.saleId, row.cents]))
  const repeated = [...groups.values()].filter(group => group.length > 1)
  if (!repeated.length) return {}

  // Follow the notice order and limits after grouping this partner's refunds.
  const newestFirst = (a: VisibleRefund, b: VisibleRefund) =>
    Date.parse(b.occurredAt) - Date.parse(a.occurredAt) || (a.id < b.id ? -1 : Number(a.id > b.id))
  for (const group of repeated) group.sort(newestFirst)
  const sample = repeated.sort((a, b) => newestFirst(a[0], b[0])).slice(0, 10)
  const saleIds = new Set(sample.map(group => group[0].saleId))
  const lines = periodLines.filter(line => saleIds.has(line.saleId))
  const bySale = groupBy(lines, line => line.saleId)
  const byFact = groupBy(lines, line => line.factId)
  const posted = (rows?: typeof lines) => rows ? sum(rows.map(line => line.commissionCents)) : null
  const items = sample.map(group => {
    const { saleId, mode, cents } = group[0]
    return {
      saleId, mode, saleCommissionCents: posted(bySale.get(saleId)), centsEach: cents, refundCount: group.length,
      refunds: group.slice(0, 5).map(({ id, occurredAt }) => ({
        factId: id, occurredAt, postedCommissionCents: posted(byFact.get(id)),
      })),
    }
  })
  return { referenceReview: {
    total: repeated.length, omitted: repeated.length - items.length, items,
    reason: 'Check these commissions against billing. Equal refunds may be separate returns. References are withheld. ' +
      'Commission amounts cover posted lines in this period. Null means no visible line. Count each sale once across groups and timing notices.',
    next: 'Up to 10 groups and 5 IDs per group are shown. To find the rest, group positive in-period refund facts by saleId and cents. ' +
      'With company permission, read source.inspect({}) from offset 0. If refundNotices is present, ' +
      'advance offset by its items.length until you reach refundNotices.total. ' +
      'Match this report’s mode, sale IDs and refund IDs. Check facts, lines and pending in commission.explain({saleId}) even without a notice.',
  } }
}

function runReport(book: Book, input: Data, ctx: Context) {
  const filters = reportFilters(book, input, ctx)
  const { partnerId, mode, start, end, cutoff } = filters
  const exceptions: ReportException[] = []
  const ledger = reportLedger(book, filters, exceptions)
  const { batches, receipts, reviews, applied } = settlements(book, filters, ledger, exceptions, ctx)
  const { clicks, milestones, influence, coverage, latestStage, invalidObservationCount,
    influencedSaleCount, influencedCollectedCents } = observations(book, filters, ledger.claims, ledger.facts)

  const { sales } = ledger
  const lines = ledger.lineRows.map(row => {
    if (row.kind !== 'refund') return row
    const rule = adjustmentRule(ledger.terms.get(row.termsId))
    const manualReviewCents = reviews.get(row.id)
    if (manualReviewCents) exceptions.push({ code: 'refund_manual_review', recordId: row.id, partnerId: row.partnerId })
    const offset = applied.get(row.id)
    if (offset) exceptions.push({ code: 'refund_manual_review_offset', recordId: row.id, partnerId: row.partnerId, batchId: offset.batchId })
    return { ...row, ...(rule && { adjustmentRule: rule }), ...(manualReviewCents && { manualReviewCents }),
      ...(offset && { appliedManualReviewCents: offset.cents }) }
  })
  const linesByFact = groupBy(lines, row => row.factId)
  const postedFactIds = new Set([...ledger.lines.values()].map(line => line.factId))
  const visibleSaleIds = new Set([...lines.map(row => row.saleId), ...influence.map(row => row.saleId)])
  const claimsWithPaidSales = new Set<string>()
  for (const [saleId, claim] of ledger.effectiveClaims) {
    if (!filters.partner(claim.partnerId)) continue
    claimsWithPaidSales.add(claim.id)
    visibleSaleIds.add(saleId)
  }
  const facts = []
  const refunds = []
  for (const fact of ledger.facts.values()) {
    const linkedLines = linesByFact.get(fact.id) ?? []
    const inPeriod = filters.inPeriod(fact.occurredAt)
    const effective = ledger.effectiveClaims.get(fact.saleId)
    const activeScope = effective !== undefined && filters.partner(effective.partnerId)
    const sale = ledger.facts.get(fact.saleId)
    const matchesSale = sale?.kind === 'sale' && fact.customer === sale.customer && fact.offering === sale.offering
    const ownUnpostedAdjustment = activeScope && matchesSale && !postedFactIds.has(fact.id)
    if (partnerId !== null && linkedLines.length === 0
      && !(fact.kind === 'sale' && visibleSaleIds.has(fact.id)) && !ownUnpostedAdjustment) continue
    if (!inPeriod && linkedLines.length === 0 && !visibleSaleIds.has(fact.id)) continue
    if (inPeriod && fact.kind !== 'sale' && linkedLines.length === 0) {
      exceptions.push({
        code: matchesSale ? 'adjustment_without_line' : 'adjustment_without_sale',
        recordId: fact.id,
        ...(activeScope && { partnerId: effective.partnerId }),
      })
    }
    const row = {
      id: fact.id, saleId: fact.saleId, kind: fact.kind, cents: fact.cents, occurredAt: fact.occurredAt,
      inPeriod, lineIds: linkedLines.map(row => row.id),
      ...(filters.includeNotes && { evidence: fact.evidence }),
    }
    facts.push(row)
    // Use the same redacted activity rows for both the count and the comparisons.
    if (inPeriod && row.kind === 'refund' && row.cents > 0) refunds.push({ ...row, mode: fact.mode })
  }

  const supportingClaimIds = new Set([
    ...lines.map(row => row.claimId), ...sales.map(row => row.claimId),
    ...milestones.map(row => row.claimId), ...influence.map(row => row.claimId),
  ])
  const claims = []
  for (const claim of ledger.claims.values()) {
    if (!filters.partner(claim.partnerId)) continue
    const inPeriod = filters.inPeriod(claim.occurredAt)
    if (!inPeriod && !supportingClaimIds.has(claim.id)) continue
    const stage = latestStage.get(claim.id)
    const term = ledger.terms.get(claim.termsId)
    claims.push({
      id: claim.id, partnerId: claim.partnerId, termsId: claim.termsId,
      track: term?.track ?? null, programme: term?.programme ?? null, kind: claim.kind,
      occurredAt: claim.occurredAt, inPeriod, stage: stage?.stage ?? 'recorded',
      stageObservationId: stage?.id ?? null, paidAttributable: claimsWithPaidSales.has(claim.id),
      ...(filters.includeNotes && { evidence: claim.evidence }),
    })
  }

  const qualified = new Map(milestones.filter(row => row.stage === 'qualified').map(row => [row.claimId, row]))
  const qualifiedByPartner = groupBy([...qualified.values()], row => row.partnerId)
  const periodLines = lines.filter(row => row.inPeriod)
  const periodClaims = claims.filter(row => row.inPeriod)
  const periodReceipts = receipts.filter(row => row.inPeriod)
  const totals = {
    ...basisTotals(sales), ...commissionTotals(periodLines), ...receiptTotals(periodReceipts),
    claimCount: periodClaims.length, clickCount: clicks.length, qualifiedCount: qualified.size, influencedSaleCount, influencedCollectedCents,
  }
  const salesByPartner = groupBy(sales, row => row.partnerId)
  const linesByPartner = groupBy(lines, row => row.partnerId)
  const receiptsByPartner = groupBy(receipts, row => row.partnerId)
  const claimsByPartner = groupBy(periodClaims, row => row.partnerId)
  const clicksByPartner = groupBy(clicks, row => row.partnerId)
  const influenceByPartner = groupBy(influence, row => row.partnerId)
  const byPartner = book.partners.filter(partner => filters.partner(partner.id)).map(partner => {
    const id = partner.id
    const partnerLines = linesByPartner.get(id) ?? []
    const partnerReceipts = receiptsByPartner.get(id) ?? []
    const balance = balanceTotals(partnerLines, reviews, applied, partnerReceipts)
    // The signed ledger includes the full refund. A review is not authority
    // to deduct it from another sale or from another partner's earnings.
    const outstanding = sum([balance.pendingCents, balance.manualReviewCents])
    const partnerInfluencedSales = new Map(influenceByPartner.get(id)?.map(row => [row.saleId, row.collectedCents]))
    return {
      partnerId: id,
      ...basisTotals(salesByPartner.get(id) ?? []),
      ...commissionTotals(partnerLines.filter(row => row.inPeriod)),
      ...receiptTotals(partnerReceipts.filter(row => row.inPeriod)),
      claimCount: claimsByPartner.get(id)?.length ?? 0,
      qualifiedCount: qualifiedByPartner.get(id)?.length ?? 0,
      clickCount: clicksByPartner.get(id)?.length ?? 0,
      influencedSaleCount: partnerInfluencedSales.size,
      influencedCollectedCents: sum(partnerInfluencedSales.values()),
      balances: { ...balance, owedCents: Math.max(0, outstanding), creditCents: Math.max(0, -outstanding) },
    }
  })
  const balances = {
    ...balanceTotals(lines, reviews, applied, receipts),
    owedCents: sum(byPartner.map(row => row.balances.owedCents)),
    creditCents: sum(byPartner.map(row => row.balances.creditCents)),
  }
  const salesByProgramme = groupBy(sales, row => row.programme)
  const linesByProgramme = groupBy(periodLines, row => ledger.terms.get(row.termsId)?.programme ?? null)
  const claimsByProgramme = groupBy(periodClaims, row => row.programme)
  const programmes = new Set([...salesByProgramme.keys(), ...linesByProgramme.keys(), ...claimsByProgramme.keys()])
  const byProgramme = Array.from(programmes, programme => ({
    programme,
    ...basisTotals(salesByProgramme.get(programme) ?? []),
    ...commissionTotals(linesByProgramme.get(programme) ?? []),
    claimCount: claimsByProgramme.get(programme)?.length ?? 0,
  }))
  const byTrack = (['affiliate', 'agency', null] as const).map(track => ({
    track, ...basisTotals(sales.filter(row => row.track === track)),
    ...commissionTotals(periodLines.filter(row => (ledger.terms.get(row.termsId)?.track ?? null) === track)),
    claimCount: periodClaims.filter(row => row.track === track).length,
  }))
  const byClaimKind = (['link', 'code', 'introduction', 'registration'] as const).map(kind => ({
    kind, ...basisTotals(sales.filter(row => row.kind === kind)),
    claimCount: periodClaims.filter(row => row.kind === kind).length,
  }))
  const byClaimStage = Array.from(groupBy(periodClaims, row => row.stage), ([stage, rows]) => ({
    stage, claimCount: rows.length,
  }))
  const observed = {
    clicks: clicks.length, claims: periodClaims.length, stages: milestones.length,
    billing: facts.filter(row => row.inPeriod).length, commission: periodLines.length,
    settlement: periodReceipts.length, influence: influence.length,
  }
  return {
    partnerId, mode, start, end, cutoff, currency: 'USD',
    ...(isCompany(ctx) && {
      refundCheck: {
        refundCount: refunds.length,
        references: filters.includeNotes ? 'included' : 'withheld',
        ...(partnerId !== null && referenceReview(refunds, periodLines)),
        scope: 'Positive refunds visible in this mode and activity period through cutoff. Later cohort outcomes are excluded.',
        rule: filters.includeNotes
          ? 'For the same sale and amount, flag refunds less than 24 hours apart or with identical references.'
          : 'For the same sale and amount, flag only refunds less than 24 hours apart. With partnerId or outcomesThrough, references are not compared.',
        next: 'A duplicate can go unflagged. Before ranking partners, read all pages of source.inspect({}) using offset without source or date filters. ' +
          'For each sale under review, use commission.explain({saleId}) to check posted and pending lines. ' +
          'Compare refund IDs, references, UTC times and amounts with billing. Leave distinct or uncertain returns unchanged.',
      },
      ...refundNotices(refunds),
    }),
    totals, balances, byPartner, byProgramme, byTrack, byClaimKind, byClaimStage,
    ...(filters.outcomes && { cohort: referralCohort(book, filters, ledger) }),
    coverage: { observed, intervals: coverage, invalidObservationCount },
    sales, claims, clicks, milestones, influence, facts, lines, batches, receipts, exceptions,
  }
}

export type Report = ReturnType<typeof runReport>

export const commands: Commands = {
  'report.recruitment': recruitment,
  'report.pipeline': pipeline,
  'report.run': runReport,
  'report.export': (book, input, ctx) => {
    const report = runReport(book, input, ctx)
    const { partnerId, mode, start, end, cutoff, currency } = report
    return {
      partnerId, mode, start, end, cutoff, currency,
      contentType: 'text/csv; charset=utf-8', csv: csvReport(report),
    }
  },
}
