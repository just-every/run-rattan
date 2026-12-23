import type { Book, Claim, Fact, Line } from '../model.ts'
import { correctedAmounts } from '../billing/corrections.ts'
import { basisVerifier } from './basis.ts'
import { creditAtCutoff } from './credit.ts'
import { nonblank, sum, utc } from './filters.ts'
import type { Filters } from './filters.ts'
import type { ReportException } from './settlements.ts'

/** Why a credited payment rightly earned nothing. */
const nothingEarned = ['outside_renewal_term', 'after_partner_left'] as const

export function reportLedger(book: Book, filters: Filters, exceptions: ReportException[]) {
  const credit = creditAtCutoff(book, filters)
  const partners = new Set(book.partners.map(partner => partner.id))
  const terms = new Map(book.terms.map(term => [term.id, term]))
  const claims = new Map<string, Claim>()
  for (const claim of book.claims) {
    if (!filters.asOf(claim.occurredAt)) continue
    if (!partners.has(claim.partnerId) || !nonblank(claim.evidence)) {
      if (filters.partner(claim.partnerId) && filters.inPeriod(claim.occurredAt)) {
        exceptions.push({ code: 'claim_without_source', recordId: claim.id, partnerId: claim.partnerId })
      }
      continue
    }
    claims.set(claim.id, claim)
    if (!terms.has(claim.termsId) && filters.partner(claim.partnerId) && filters.inPeriod(claim.occurredAt)) {
      exceptions.push({ code: 'claim_without_terms', recordId: claim.id, partnerId: claim.partnerId })
    }
  }

  const corrected = correctedAmounts(book)
  const facts = new Map<string, Fact>()
  for (const fact of book.facts) {
    if (fact.mode !== filters.mode || !filters.asOf(fact.occurredAt)) continue
    if (Number.isSafeInteger(fact.cents) && nonblank(fact.evidence)
      && (fact.kind !== 'sale' || (fact.id === fact.saleId && (fact.cents > 0 || corrected.has(fact.id))))) {
      facts.set(fact.id, fact)
    } else if (filters.partnerId === null && filters.inPeriod(fact.occurredAt)) {
      exceptions.push({ code: 'fact_without_valid_collection_or_source', recordId: fact.id })
    }
  }

  const decisions = new Map(book.decisions.map(decision => [decision.saleId, decision]))
  const effectiveClaims = new Map<string, Claim>()
  const invalidSales = new Set<string>()
  const lines = new Map<string, Line>()
  for (const line of book.lines) {
    if (line.mode !== filters.mode || !filters.asOf(line.occurredAt)) continue
    const sale = facts.get(line.saleId)
    const fact = facts.get(line.factId)
    const claim = claims.get(line.claimId)
    const maturity = utc(line.maturesAt)
    if (sale?.kind !== 'sale' || !fact || fact.saleId !== sale.id
      || fact.customer !== sale.customer || fact.offering !== sale.offering
      || !claim || claim.partnerId !== line.partnerId
      || claim.customer !== sale.customer || claim.offering !== sale.offering
      || !terms.has(line.termsId) || maturity === undefined
      || !Number.isSafeInteger(line.basis) || !Number.isSafeInteger(line.cents)) {
      invalidSales.add(line.saleId)
      if (filters.partner(line.partnerId)) {
        exceptions.push({ code: 'line_without_valid_source', recordId: line.id, partnerId: line.partnerId })
      }
      continue
    }
    if (lines.has(line.id)) {
      invalidSales.add(line.saleId)
      invalidSales.add(lines.get(line.id)!.saleId)
      if (filters.partner(line.partnerId)) {
        exceptions.push({ code: 'duplicate_line_id', recordId: line.id, partnerId: line.partnerId })
      }
      continue
    }
    lines.set(line.id, line)
  }
  const linesBySale = new Map<string, Line[]>()
  for (const line of lines.values()) {
    const saleLines = linesBySale.get(line.saleId) ?? []
    saleLines.push(line)
    linesBySale.set(line.saleId, saleLines)
  }

  const reconciled = basisVerifier(book, credit)
  const sales = []
  const attributedBasis = new Map<string, { grossBasisCents: number; basisAdjustmentsCents: number }>()
  for (const sale of facts.values()) {
    // A withdrawn sale keeps its reversed entries but was never a collection.
    if (sale.kind !== 'sale' || sale.cents === 0) continue
    const decision = decisions.get(sale.id)
    const claim = decision?.claimId == null ? undefined : claims.get(decision.claimId)
    const saleInPeriod = filters.inPeriod(sale.occurredAt)
    if (!claim || claim.customer !== sale.customer || claim.offering !== sale.offering) {
      if (filters.partnerId === null && saleInPeriod) {
        exceptions.push({ code: 'sale_without_effective_claim', recordId: sale.id })
      }
      continue
    }
    effectiveClaims.set(sale.id, claim)
    if (!filters.partner(claim.partnerId)) continue

    const history = linesBySale.get(sale.id) ?? []
    const saleLines = history.filter(line => line.claimId === claim.id)
    const basisReconciled = !invalidSales.has(sale.id) && reconciled(sale, claim, history)
    if (basisReconciled) {
      for (const line of saleLines) {
        // Reversing a sale leg removes its gross basis. Only signed
        // adjustments to the source collection belong in adjustments.
        const originalBasis = line.factId === sale.id
        attributedBasis.set(line.id, {
          grossBasisCents: originalBasis ? line.basis : 0,
          basisAdjustmentsCents: originalBasis ? 0 : line.basis,
        })
      }
    }

    const periodLines = saleLines.filter(line => filters.inPeriod(line.occurredAt))
    if (!saleInPeriod && periodLines.length === 0) continue
    if (!basisReconciled) {
      const issue = credit.exclusions.get(sale.id)
      if (issue && filters.partnerId === null) {
        exceptions.push({ code: issue, recordId: sale.id, partnerId: claim.partnerId })
      }
      exceptions.push({
        code: 'sale_basis_not_reconciled', recordId: sale.id, partnerId: claim.partnerId,
      })
    }
    const grossBasisCents = sum(periodLines.map(line => attributedBasis.get(line.id)?.grossBasisCents ?? 0))
    const basisAdjustmentsCents = sum(periodLines.map(line => attributedBasis.get(line.id)?.basisAdjustmentsCents ?? 0))
    const term = terms.get(claim.termsId), ended = history.length === 0 ? nothingEarned.find(code => code === credit.exclusions.get(sale.id)) : undefined
    sales.push({
      saleId: sale.id, claimId: claim.id, partnerId: claim.partnerId, termsId: claim.termsId,
      track: term?.track ?? null, programme: term?.programme ?? null, kind: claim.kind,
      occurredAt: sale.occurredAt, saleInPeriod, collectedCents: sale.cents, basisReconciled,
      grossBasisCents, basisAdjustmentsCents, netBasisCents: sum([grossBasisCents, basisAdjustmentsCents]),
      basisLineIds: periodLines.map(line => line.id),
      ...(ended && { code: ended }),
      ...(filters.partnerId === null && decision && {
        ...(filters.includeNotes && { decisionReason: decision.reason }), consideredClaimIds: [...decision.considered],
      }),
    })
  }

  const visibleLines = [...lines.values()].filter(line => filters.partner(line.partnerId))
  const lineRows = visibleLines.map(line => {
    const fact = facts.get(line.factId)!
    const isGross = fact.kind === 'sale' && line.cents > 0
    return {
      id: line.id, saleId: line.saleId, factId: line.factId, kind: fact.kind, partnerId: line.partnerId,
      claimId: line.claimId, termsId: line.termsId, basisCents: line.basis, commissionCents: line.cents,
      grossCommissionCents: isGross ? line.cents : 0, commissionAdjustmentsCents: isGross ? 0 : line.cents,
      attributedGrossBasisCents: attributedBasis.get(line.id)?.grossBasisCents ?? 0,
      attributedBasisAdjustmentsCents: attributedBasis.get(line.id)?.basisAdjustmentsCents ?? 0,
      occurredAt: line.occurredAt, maturesAt: line.maturesAt, inPeriod: filters.inPeriod(line.occurredAt),
      maturity: filters.asOf(line.maturesAt) ? 'matured' : 'held',
      ...(filters.includeNotes && { reason: line.reason }),
    }
  })
  return { claims, facts, terms, lines, lineRows, sales, effectiveClaims, credit }
}
