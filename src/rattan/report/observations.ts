import { funnel } from './funnel.ts'
import type { Book, Claim, Fact } from '../model.ts'
import { nonblank, sum, utc } from './filters.ts'
import type { Filters } from './filters.ts'

const claimStages = ['acknowledged', 'qualified', 'declined', 'linked', 'won', 'lost', 'expired']
const sources = ['clicks', 'claims', 'stages', 'billing', 'commission', 'settlement', 'influence']

export function observations(
  book: Book, filters: Filters, claims: Map<string, Claim>, facts: Map<string, Fact>,
) {
  const clicks = []
  const milestones = []
  const influence = []
  const coverage = []
  let invalidObservationCount = 0
  const seen = new Set<string>()
  for (const row of funnel(book, filters, claims)) {
    if (!row || typeof row !== 'object' || row.mode !== filters.mode || !filters.asOf(row.occurredAt)) continue
    const partnerId = row.partnerId
    if (partnerId === undefined) {
      if (filters.partnerId !== null || row.type !== 'coverage') continue
    } else if (!nonblank(partnerId) || !filters.partner(partnerId)) continue
    if (nonblank(partnerId) && !book.partners.some(partner => partner.id === partnerId)) continue

    if (!nonblank(row.id) || !nonblank(row.evidence)) {
      if (filters.inPeriod(row.occurredAt)) invalidObservationCount++
      continue
    }
    const key = JSON.stringify([partnerId, row.type, row.sourceId ?? row.id])
    if (seen.has(key)) continue

    const occurredAt = utc(row.occurredAt)!
    const entry = { id: row.id, occurredAt, ...(filters.partnerId === null && { evidence: row.evidence }) }
    if (row.type === 'coverage') {
      const start = utc(row.start)
      const end = utc(row.end, true)
      if (start && end && start <= end && end <= occurredAt
        && typeof row.source === 'string' && sources.includes(row.source)) {
        if ((!filters.start || end >= filters.start) && start <= filters.cutoff) {
          coverage.push({ ...entry, partnerId: nonblank(partnerId) ? partnerId : null, source: row.source, start, end })
        }
        seen.add(key)
        continue
      }
    } else if (nonblank(partnerId)) {
      if (row.type === 'click') {
        if (filters.inPeriod(occurredAt)) clicks.push({ ...entry, partnerId })
        seen.add(key)
        continue
      }
      const claim = nonblank(row.claimId) ? claims.get(row.claimId) : undefined
      if (claim && claim.partnerId === partnerId && utc(claim.occurredAt)! <= occurredAt) {
        if (row.type === 'stage' && typeof row.stage === 'string' && claimStages.includes(row.stage)) {
          milestones.push({ ...entry, partnerId, claimId: claim.id, stage: row.stage })
          seen.add(key)
          continue
        }
        if (row.type === 'influence' && nonblank(row.saleId)) {
          const sale = facts.get(row.saleId)
          if (sale?.kind === 'sale' && sale.id === sale.saleId && sale.customer === claim.customer
            && sale.offering === claim.offering && utc(claim.occurredAt)! <= utc(sale.occurredAt)!) {
            if (filters.inPeriod(sale.occurredAt)) {
              influence.push({ ...entry, partnerId, claimId: claim.id, saleId: sale.id,
                saleOccurredAt: sale.occurredAt, collectedCents: sale.cents })
            }
            seen.add(key)
            continue
          }
        }
      }
    }
    if (filters.inPeriod(occurredAt)) invalidObservationCount++
  }
  const latestStage = new Map<string, (typeof milestones)[number]>()
  for (const milestone of milestones) {
    const previous = latestStage.get(milestone.claimId)
    if (!previous || milestone.occurredAt >= previous.occurredAt) latestStage.set(milestone.claimId, milestone)
  }
  const influencedSales = new Map(influence.map(row => [row.saleId, row.collectedCents]))
  return {
    clicks, milestones: milestones.filter(row => filters.inPeriod(row.occurredAt)), influence, coverage,
    latestStage, invalidObservationCount, influencedCollectedCents: sum(influencedSales.values()),
    influencedSaleCount: influencedSales.size,
  }
}
