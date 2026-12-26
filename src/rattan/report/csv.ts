import type { Report } from './index.ts'

type Cell = string | number | boolean | null | undefined | readonly string[]
type Row = Record<string, Cell>

const activityColumns = [
  'recordType', 'id', 'partnerId', 'mode', 'currency', 'start', 'end', 'cutoff',
  'occurredAt', 'maturesAt', 'inPeriod', 'saleInPeriod', 'kind', 'stage', 'track', 'programme',
  'status', 'maturity', 'source', 'code', 'reconciled', 'basisReconciled', 'paidAttributable',
  'saleId', 'saleOccurredAt', 'claimId', 'stageObservationId', 'factId', 'termsId', 'batchId',
  'recordId', 'lineIds', 'basisLineIds', 'consideredClaimIds', 'reason', 'decisionReason', 'evidence',
  'cents', 'collectedCents', 'basisCents', 'commissionCents', 'grossBasisCents', 'basisAdjustmentsCents',
  'attributedGrossBasisCents', 'attributedBasisAdjustmentsCents', 'netBasisCents',
  'grossCommissionCents', 'commissionAdjustmentsCents', 'netCommissionCents',
  'recordedSettledCents', 'reconciledSettledCents', 'settledCents', 'saleCount', 'claimCount',
  'clickCount', 'qualifiedCount', 'influencedSaleCount', 'influencedCollectedCents',
  'adjustmentRule', 'manualReviewCents', 'appliedManualReviewCents', 'metric', 'value',
]

function cell(value: Cell): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  const original = typeof value === 'string' ? value : JSON.stringify(value)
  const normalized = original.normalize('NFKC')
  const dangerous = /^[\s\p{Cc}\p{Cf}]*[=+\-@]/u.test(normalized)
    || /^[\s\p{Cc}\p{Cf}]*[\t\r\n]/u.test(normalized)
  const safe = dangerous ? "'" + original : original
  return '"' + safe.replace(/"/g, '""') + '"'
}

export function csvReport(report: Report): string {
  const { partnerId, mode, start, end, cutoff, currency } = report
  const columns = !report.cohort ? activityColumns : [...activityColumns,
    'offering', 'outcomesThrough', 'recordedAt', 'receivedAt', 'decidedAt', 'qualified', 'won',
    'outcome', 'anchorSaleId', 'firstSaleId', 'firstCustomerSaleId', 'firstCustomer', 'credit', 'firstRefundStatus',
    'refundStatus', 'refundedCents', 'afterRefundsCents', 'basisDeltaCents',
  ]
  const result = [columns.join(',')]
  const write = (recordType: string, row: Row) => {
    const record: Row = { recordType, partnerId, mode, currency, cutoff, ...row }
    result.push(columns.map(column => cell(record[column])).join(','))
  }
  const metrics = (recordType: string, values: Record<string, number>, row: Row = {}) => {
    for (const [metric, value] of Object.entries(values)) write(recordType, { ...row, metric, value })
  }
  write('report', { start, end })
  metrics('period_total', report.totals)
  metrics('cutoff_balance', report.balances)
  metrics('observed_coverage', report.coverage.observed)
  metrics('observed_coverage', { invalidObservationCount: report.coverage.invalidObservationCount })
  for (const { balances, ...row } of report.byPartner) {
    write('partner_total', row)
    metrics('partner_balance', balances, { partnerId: row.partnerId })
  }
  for (const row of report.byProgramme) write('programme_total', row)
  for (const row of report.byTrack) write('track_total', row)
  for (const row of report.byClaimKind) write('claim_kind_total', row)
  for (const row of report.byClaimStage) write('claim_stage_total', row)
  for (const row of report.coverage.intervals) write('coverage_interval', row)
  for (const row of report.sales) write('sale', row)
  for (const row of report.claims) write('claim', row)
  for (const row of report.clicks) write('click', row)
  for (const row of report.milestones) write('milestone', row)
  for (const row of report.influence) write('influence', row)
  for (const row of report.facts) write('fact', row)
  for (const row of report.lines) write('commission_line', row)
  for (const row of report.batches) write('batch', row)
  for (const row of report.receipts) write('receipt', row)
  for (const row of report.exceptions) write('exception', row)
  if (report.cohort) {
    const { cutoff, outcomesThrough, totals, groups, referrals, coverage, basis } = report.cohort
    const window = { start, end, cutoff, outcomesThrough }
    for (const [metric, value] of Object.entries(basis)) write('cohort_basis', { ...window, metric, value })
    metrics('cohort_total', totals, window)
    for (const { programme, offering, partnerId, ...group } of groups) {
      metrics('cohort_group', group, { ...window, programme, offering, partnerId })
    }
    for (const { milestones, payments, ...referral } of referrals) {
      const { partnerId, programme, offering, claimId, termsId } = referral
      const reference = { ...window, partnerId, programme, offering, claimId, termsId }
      write('cohort_referral', { ...window, ...referral })
      for (const event of milestones) write('cohort_stage', { ...reference, ...event })
      for (const { adjustments, ...sale } of payments) {
        write('cohort_payment', { ...reference, ...sale })
        for (const event of adjustments) write('cohort_adjustment', { ...reference, saleId: sale.saleId, ...event })
      }
    }
    for (const [metric, value] of Object.entries(coverage)) {
      if (typeof value === 'number' || typeof value === 'string') write('cohort_coverage', { ...window, metric, value })
    }
    for (const entry of coverage.intervals) write('cohort_interval', { ...window, ...entry })
    for (const entry of coverage.excludedReferrals) write('cohort_excluded_referral', { ...window, ...entry })
    for (const entry of coverage.excludedSales ?? []) write('cohort_excluded_sale', { ...window, ...entry })
    for (const entry of coverage.exceptions ?? []) write('cohort_exception', { ...window, ...entry })
  }
  return result.join('\r\n') + '\r\n'
}
