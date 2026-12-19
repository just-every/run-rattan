import type { Book, Claim, Data } from '../model.ts'
import { nonblank, utc, type Filters } from './filters.ts'

// A checkout can repeat a site observation, even on another sale. Legacy
// checkouts carry the link and click instant but no site event ID.
function* clicks(book: Book, filters: Filters): Generator<Data> {
  const tokens = new Set<string>()
  for (const row of book.extra['tracking.clicks'] ?? []) {
    if (row.mode !== filters.mode || row.consent !== true || !nonblank(row.observationId)) continue
    tokens.add(JSON.stringify([row.linkId, utc(row.occurredAt)]))
    yield {
      type: 'click', id: row.observationId, sourceId: row.id, mode: row.mode,
      partnerId: row.partnerId, occurredAt: row.occurredAt, evidence: row.evidence,
    }
  }

  // Inspection verifies consent, chronology, membership and terms. Count
  // eligible clicks even if a code or a named introduction took credit.
  for (const outcome of book.extra['tracking.attributions'] ?? []) {
    if (outcome.mode !== filters.mode || !Array.isArray(outcome.candidates)) continue
    for (const candidate of outcome.candidates) {
      if (candidate?.source !== 'click-token' || candidate.status !== 'eligible') continue
      const occurredAt = utc(candidate.occurredAt)
      const key = JSON.stringify([candidate.identifier, occurredAt])
      if (!occurredAt || tokens.has(key)) continue
      tokens.add(key)
      yield {
        type: 'click', id: 'click:' + candidate.identifier + ':' + occurredAt,
        mode: outcome.mode, partnerId: candidate.partnerId, occurredAt, evidence: outcome.evidence,
      }
    }
  }
}

export function* funnel(book: Book, filters: Filters, claims: Map<string, Claim>): Generator<Data> {
  yield* clicks(book, filters)
  const modes = new Map((book.extra['tracking.attributions'] ?? []).map(row => [row.claimId, row.mode]))
  const perClaim = new Map<string, number>()
  for (const row of book.extra['claims.milestones'] ?? []) {
    if (!nonblank(row.claimId) || !nonblank(row.id) || row.status === 'transport' || row.status === 'stage') continue
    const claim = claims.get(row.claimId)
    if (!claim) continue
    // Named claims have no mode. Their operational milestones belong to live.
    const mode = modes.get(claim.id) ?? 'live'
    const number = (perClaim.get(claim.id) ?? 0) + 1
    perClaim.set(claim.id, number)
    yield {
      type: 'stage', mode, sourceId: row.id, partnerId: claim.partnerId, claimId: claim.id, stage: row.status,
      occurredAt: row.occurredAt, evidence: row.evidence,
      // The original CRM event ID is private. Use a stable claim-local reference.
      id: filters.partnerId === null ? row.id : 'stage:' + claim.id + ':' + number,
    }
  }
  if (Array.isArray(book.extra.report)) yield* book.extra.report
}
