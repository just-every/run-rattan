import { requireCompany } from '../access.ts'
import type { Book, Context, Data } from '../model.ts'
import { pipelineReference as reference } from '../revision.ts'
import { pageWindow } from './filters.ts'
import { namedSubmissions } from './first-referrals.ts'
import { followThrough } from './progress.ts'

// Only an evidenced agency submission joins the live population. Neither
// a migration snapshot nor a shadow close records a native submission.
export function introductionPage(book: Book, input: Data, ctx: Context) {
  requireCompany(ctx)
  const window = pageWindow(input, ctx.now)
  const { start, cutoff, limit, offset } = window
  const partners = new Set(book.partners.map(row => row.id))
  const seen = new Set<string>()
  const selected = []
  for (const { partnerId, referral, recordedBySubmitter } of namedSubmissions(book, partners, ctx.now)) {
    const { kind, occurredAt, claimId, termsId, recordedAt } = referral
    if (kind !== 'introduction' || occurredAt < start || occurredAt > cutoff || seen.has(claimId)) continue
    seen.add(claimId)
    selected.push({ partnerId, claimId, termsId, occurredAt, recordedAt, recordedBySubmitter })
  }
  selected.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || (a.claimId < b.claimId ? -1 : 1))
  const next = offset + limit
  return { ...window, asOf: ctx.now, nextOffset: next < selected.length ? next : null, items: selected.slice(offset, next) }
}

export async function pipeline(book: Book, input: Data, ctx: Context) {
  const { items, ...page } = introductionPage(book, input, ctx)
  const progress = followThrough(book, items, page.asOf)
  const introductions = await Promise.all(items.map(async item => ({
    partnerId: await reference(item.partnerId), claimId: await reference(item.claimId), termsId: await reference(item.termsId),
    occurredAt: item.occurredAt, recordedAt: item.recordedAt, recordedBySubmitter: item.recordedBySubmitter,
    ageDays: Math.floor((Date.parse(page.asOf) - Date.parse(item.occurredAt)) / 86_400_000),
    ...await progress(item),
  })))
  const count = (status: string) => introductions.filter(row => row.status === status).length
  return {
    ...page, mode: 'live', source: 'claims.submissions',
    pageTotals: {
      introductions: introductions.length, noRecordedFollowThrough: count('no_recorded_follow_through'),
      inProgress: count('in_progress'), closed: count('closed'), contested: count('contested'), ambiguous: count('ambiguous'),
    },
    introductions,
  }
}
