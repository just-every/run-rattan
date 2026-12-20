import type { Book, Claim } from '../model.ts'
import { recruitmentReference as reference } from '../revision.ts'
import { nonblank, utc } from './filters.ts'

type Referral = Pick<Claim, 'kind' | 'termsId' | 'occurredAt'> & { claimId: string; recordedAt: string }

export async function referralReference(first?: Referral) {
  if (!first) return null
  return { ...first, claimId: await reference(first.claimId), termsId: await reference(first.termsId) }
}

// A later recording may document an earlier event. Search all retained
// submissions for these partners, even across a change of terms or access.
export function firstReferrals(book: Book, partners: Set<string>, asOf: string) {
  const firstClaim = new Map<string, Referral>()
  const firstIntroduction = new Map<string, Referral>()

  function consider(index: Map<string, Referral>, partnerId: string, row: Referral) {
    const prior = index.get(partnerId)
    if (!prior || row.occurredAt < prior.occurredAt ||
        (row.occurredAt === prior.occurredAt && row.claimId < prior.claimId)) index.set(partnerId, row)
  }

  for (const { partnerId, referral } of namedSubmissions(book, partners, asOf)) {
    consider(firstClaim, partnerId, referral)
    if (referral.kind === 'introduction') consider(firstIntroduction, partnerId, referral)
  }
  return { firstClaim, firstIntroduction }
}

export function* namedSubmissions(book: Book, partners: Set<string>, asOf: string) {
  const claims = new Map(book.claims.filter(row => partners.has(row.partnerId)).map(row => [row.id, row]))
  const terms = new Map(book.terms.map(row => [row.id, row]))
  // Only claim.record writes both an evidenced named claim and its submission
  // time. Drafts, tracking, shadow closes and stage events cannot supply one.
  for (const row of book.extra['claims.submissions'] ?? []) {
    if (!nonblank(row.id) || row.status !== 'recorded') continue
    const claim = claims.get(row.id)
    if (!claim || !nonblank(claim.evidence) ||
        (claim.kind !== 'introduction' && claim.kind !== 'registration')) continue
    const { id, partnerId, termsId, kind } = claim
    const version = terms.get(termsId)
    const occurredAt = utc(claim.occurredAt)
    const recordedAt = utc(row.recordedAt)
    if (version?.track !== 'agency' || version.offering !== claim.offering ||
        row.partnerId !== partnerId || row.termsId !== termsId || row.kind !== kind ||
        row.actor !== claim.actor || row.offering !== claim.offering || row.customer !== claim.customer ||
        row.evidence !== claim.evidence || row.occurredAt !== claim.occurredAt ||
        !occurredAt || !recordedAt || occurredAt > recordedAt || recordedAt > asOf) continue
    const referral = { claimId: id, termsId, kind, occurredAt, recordedAt }
    const recordedBySubmitter = nonblank(row.recordedBy) ? row.recordedBy === claim.actor : null
    yield { partnerId, referral, recordedBySubmitter }
  }
}
