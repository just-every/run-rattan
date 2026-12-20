import type { Book, Claim, Fact } from '../model.ts'
import { nonblank, sum, utc, type Filters } from './filters.ts'
import type { reportLedger } from './ledger.ts'
import { observations } from './observations.ts'
import { usd } from './credit.ts'
import { recognition, subject, type Anchor, type Payment } from './recognition.ts'

type Ledger = ReturnType<typeof reportLedger>
type Stage = { id: string; stage: string; occurredAt: string; recordedAt: string | null }

function population(book: Book, period: Filters, through: Filters, ledger: Ledger) {
  // Named claims do not have a mode. A native historical close does have a
  // durable sale/partner pair. Keep its introduction out of live intake even
  // when the requested cutoff precedes the shadow payment.
  const sales = new Map(book.facts.filter(f => f.kind === 'sale').map(f => [f.id, f]))
  const historical = new Set<string>()
  for (const row of book.extra.shadow ?? []) {
    const sale = sales.get(String(row.saleId))
    if (sale?.mode === 'shadow') historical.add(JSON.stringify([row.partnerId, subject(sale)]))
  }
  const simulated = new Set<string>()
  if (period.mode !== 'live') {
    for (const decision of book.decisions) {
      const sale = sales.get(decision.saleId)
      if (sale?.mode !== period.mode || !through.asOf(sale.occurredAt)) continue
      for (const id of decision.considered) simulated.add(id)
    }
  }
  const referrals = new Map<string, Claim>()
  const excluded = []
  for (const claim of ledger.claims.values()) {
    if (!period.partner(claim.partnerId) || !period.inPeriod(claim.occurredAt)
      || (claim.kind !== 'introduction' && claim.kind !== 'registration')) continue
    const close = historical.has(JSON.stringify([claim.partnerId, subject(claim)]))
    if (close ? period.mode !== 'shadow' : period.mode !== 'live' && !simulated.has(claim.id)) continue
    const term = ledger.terms.get(claim.termsId)
    if (!term || term.track !== 'agency' || term.offering !== claim.offering || !nonblank(term.programme)
      || !nonblank(claim.customer) || !usd(term) || !usd(claim)) {
      excluded.push({ claimId: claim.id, code: term && (!usd(term) || !usd(claim)) ? 'unsupported_currency' : 'invalid_referral' })
      continue
    }
    referrals.set(claim.id, claim)
  }
  return { referrals, excluded }
}

function stages(book: Book, through: Filters, claims: Map<string, Claim>, facts: Map<string, Fact>) {
  const observed = observations(book, through, claims, facts)
  const recorded = new Map((book.extra['claims.milestones'] ?? []).map(row => [row.id, utc(row.recordedAt)]))
  const milestones = new Map<string, Stage[]>()
  for (const { claimId, id, stage, occurredAt } of observed.milestones) {
    if (stage !== 'qualified' && stage !== 'won') continue
    const list = milestones.get(claimId) ?? []
    list.push({ id, stage, occurredAt, recordedAt: through.partnerId === null ? recorded.get(id) ?? null : null })
    milestones.set(claimId, list)
  }
  return { milestones, intervals: observed.coverage, invalidObservationCount: observed.invalidObservationCount }
}

function outcome(claim: Claim, payments: Payment[], anchor: Anchor | undefined, company: boolean) {
  if (payments.length) return 'attributed'
  if (!company) return 'not_attributed'
  if (!anchor) return 'no_collection_observed'
  if (utc(anchor.sale.occurredAt)! < utc(claim.occurredAt)!) return 'prior_collection'
  return anchor.issue ? 'unresolved' : 'not_credited'
}

function journeys(book: Book, period: Filters, through: Filters, ledger: Ledger) {
  const company = period.partnerId === null
  const { referrals, excluded } = population(book, period, through, ledger)
  const recognized = recognition(book, through, new Set(referrals.keys()),
    period.cutoff === through.cutoff ? ledger : undefined)
  const events = stages(book, through, ledger.claims, recognized.facts)
  const submissions = new Map((book.extra['claims.submissions'] ?? []).map(row => [row.id, utc(row.recordedAt)]))
  const rows = Array.from(referrals.values(), claim => {
    const milestones = events.milestones.get(claim.id) ?? []
    const payments = recognized.payments.get(claim.id) ?? []
    const anchor = recognized.anchors.get(subject(claim))
    return {
      claimId: claim.id, kind: claim.kind, partnerId: claim.partnerId, programme: ledger.terms.get(claim.termsId)!.programme,
      offering: claim.offering, termsId: claim.termsId, occurredAt: claim.occurredAt,
      recordedAt: company ? submissions.get(claim.id) ?? null : null,
      qualified: milestones.some(event => event.stage === 'qualified'),
      won: milestones.some(event => event.stage === 'won'), milestones,
      outcome: outcome(claim, payments, anchor, company),
      ...(company && anchor && { anchorSaleId: anchor.sale.id }),
      ...(company && payments.length > 0 && { firstCustomer: payments[0].firstCustomerSaleId === payments[0].saleId }),
      firstSaleId: payments[0]?.firstSaleId ?? null, firstRefundStatus: payments[0]?.refundStatus ?? null, payments,
    }
  })
  const payments = rows.flatMap(row => row.payments)
  const receipts = payments.flatMap(p => [p.receivedAt, ...p.adjustments.map(a => a.receivedAt)])
  const late = (at: string | null) => at !== null && at > through.cutoff
  return {
    rows,
    coverage: {
      completeness: 'unknown', intervals: events.intervals, invalidObservationCount: events.invalidObservationCount,
      excludedReferrals: excluded,
      ...(company && {
        observedSaleCount: recognized.observedSales, excludedSales: recognized.excludedSales, exceptions: recognized.exceptions,
        lateReferralCount: rows.filter(row => late(row.recordedAt)).length,
        lateStageCount: rows.flatMap(row => row.milestones).filter(event => late(event.recordedAt)).length,
        lateDecisionCount: payments.filter(p => p.credit !== 'inherited_repeat' && late(p.decidedAt)).length,
        lateFactCount: receipts.filter(late).length, unknownReceiptTimeCount: receipts.filter(at => !at).length,
      }),
    },
  }
}

type Journey = ReturnType<typeof journeys>['rows'][number]

function totals(rows: Journey[], claims: Map<string, Claim>, company: boolean) {
  const paying = rows.filter(row => row.firstSaleId !== null)
  const payments = paying.flatMap(row => row.payments)
  const firstCustomers = paying.filter(row => row.firstCustomer)
  return {
    referralCount: rows.length, introductionCount: rows.filter(row => row.kind === 'introduction').length,
    registrationCount: rows.filter(row => row.kind === 'registration').length,
    qualifiedCount: rows.filter(row => row.qualified).length, wonCount: rows.filter(row => row.won).length,
    firstOfferingCount: paying.length,
    payingCustomerCount: new Set(paying.map(row => claims.get(row.claimId)!.customer)).size,
    ...(company && {
      firstCustomerCount: firstCustomers.length,
      partialFirstCustomerRefundCount: firstCustomers.filter(r => r.firstRefundStatus === 'partial').length,
      fullFirstCustomerRefundCount: firstCustomers.filter(r => r.firstRefundStatus === 'full').length,
      unresolvedCount: rows.filter(row => row.outcome === 'unresolved').length,
    }),
    attributedSaleCount: payments.length, repeatPaymentCount: payments.length - paying.length,
    partialFirstRefundCount: paying.filter(row => row.firstRefundStatus === 'partial').length,
    fullFirstRefundCount: paying.filter(row => row.firstRefundStatus === 'full').length,
    partialRefundSaleCount: payments.filter(p => p.refundStatus === 'partial').length,
    fullRefundSaleCount: payments.filter(p => p.refundStatus === 'full').length,
    collectedCents: sum(payments.map(p => p.collectedCents)), refundedCents: sum(payments.map(p => p.refundedCents)),
    afterRefundsCents: sum(payments.map(p => p.afterRefundsCents)), netBasisCents: sum(payments.map(p => p.netBasisCents)),
  }
}

export function referralCohort(book: Book, period: Filters, ledger: Ledger) {
  if (!period.outcomes) return
  const through = { ...period, ...period.outcomes }
  const company = period.partnerId === null
  const { rows, coverage } = journeys(book, period, through, ledger)
  const groups = new Map<string, Journey[]>()
  for (const row of rows) {
    const key = JSON.stringify([row.programme, row.offering, row.partnerId])
    const group = groups.get(key) ?? []
    group.push(row)
    groups.set(key, group)
  }
  return {
    start: period.start, end: period.end, mode: period.mode, currency: 'USD',
    outcomesThrough: through.outcomesThrough, cutoff: through.cutoff,
    basis: {
      population: period.mode === 'live' ? 'Named introductions and registrations by occurrence, excluding historical closes'
        : 'Simulation only. Historical introductions in shadow and named claims considered in this mode',
      timing: 'Inclusive UTC occurrence times. Current evidence and decisions can restate past results.',
      stages: 'Distinct claims with a qualification or won milestone. Neither is required for payment.',
      credit: 'First positive collection per customer, offering and mode under commission.explain, plus eligible repeats.',
      visibility: company ? 'Includes pending recognition before posting.' : 'Inherited repeats require own posted entries for each fact.',
      currency: 'Canonical USD cents only. No exchange. Check rejected or unmapped evidence separately.',
      customers: company ? 'First customer uses earliest observed collection across offerings in mode. Ties use sale ID.'
        : 'Distinct customers of credited referrals in this membership. Company-wide firsts are withheld.',
      refunds: 'Cumulative succeeded refund facts capped per sale. Disputes affect net basis separately.',
      limits: 'Observed attribution only. No inference of causation, complete history or settlement.',
    },
    totals: totals(rows, ledger.claims, company),
    groups: Array.from(groups.values(), group => {
      const { programme, offering, partnerId } = group[0]
      return { programme, offering, partnerId, ...totals(group, ledger.claims, company) }
    }),
    referrals: rows, coverage,
  }
}
