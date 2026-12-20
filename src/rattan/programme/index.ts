/**
 * Company reads and previews. Publication requires owner authority. Preview and publish take the same flat terms.
 * For example, publish these fields.
 * {
 *   id: 'affiliate-v1', programme: 'referrals', track: 'affiliate', offering: 'pro',
 *   effectiveAt: '2027-01-01', windowDays: 30, holdDays: 14, renewalDays: 0,
 *   rateBps: 0, bounty: 2500, minimum: 5000, precedence: 'code', bountyRefund: 'full',
 *   eligibleCustomers: 'new', qualification: 'paid-sale', payoutSchedule: 'monthly',
 *   adjustmentRule: 'carry-forward', promotion: 'Use approved product materials.',
 *   disclosure: 'I may earn a commission if you buy through my link.'
 * }
 *
 * An offering is the eligible product. Qualification requires evidence of a
 * positive eligible net collection. Customer eligibility requires evidence of
 * new or existing status when restricted. Weekly/monthly are payout cadences,
 * and manual denotes operator-scheduled runs. A full bounty reversal applies
 * on any reduction. Prorate reduces the bounty with the remaining basis.
 * Percentage adjustments recalculate from the remaining eligible basis.
 * After settlement, carry-forward offsets future balances and manual-review
 * preserves an exception for reconciliation under company policy. Amounts are USD cents.
 *
 * Optional currency defaults to USD. Read by id for one version, or filter the
 * history by programme, track and offering. Optional asOf selects the latest
 * effective version per scope available at that time. Preview accepts an optional
 * cohort label and its partnerIds together, as a filter on referral impact.
 * Publication covers the full programme, track and offering. Reusing a version
 * id requires identical terms. Only one version per scope can be effective at
 * an instant. The preview's assignment window assumes publication now.
 * Read lists and preview's recorded referrals accept offset (default 0) and
 * limit (default 50, max 100). Dates without a time start at midnight UTC.
 */
import { requireCompany } from '../access.ts'
import type { Book, Commands, Context, Data, Terms } from '../model.ts'
import {
  examples, field, nonnegative, opaqueId, termFields, text, track, unknownFields, utc, validateTerms,
} from './terms.ts'
import type { Issue, ProgrammeTerms } from './terms.ts'

const storedFields = [...termFields, 'publishedAt', 'publishedBy']
const previewFields = [...termFields, 'cohort', 'partnerIds', 'offset', 'limit']

function companyInput(input: Data, ctx: Context) {
  requireCompany(ctx)
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected a flat input object.')
}

function scope(version: Terms): string {
  return JSON.stringify([version.programme, version.track, version.offering])
}

function inspectStored(version: Terms) {
  const raw = { ...version }
  const { terms, issues } = validateTerms(raw)
  issues.push(...unknownFields(raw, storedFields))
  return { raw, terms, issues }
}

function describe(version: Terms, extraIssues: Issue[] = []) {
  const { raw, terms, issues } = inspectStored(version)
  const unresolved = [...issues, ...extraIssues]
  return {
    ...structuredClone(raw), ...terms,
    status: unresolved.length ? 'unresolved' : 'ready',
    unresolved,
    examples: terms && unresolved.length === 0 ? examples(terms) : [],
  }
}

function page(input: Data) {
  const offset = optionalFilter(input, 'offset', nonnegative) ?? 0
  const limit = optionalFilter(input, 'limit', nonnegative) ?? 50
  if (limit < 1 || limit > 100) throw new Error('Use a limit from 1 to 100.')
  return { offset, limit }
}

function pageItems<T>(items: T[], { offset, limit }: ReturnType<typeof page>) {
  const end = offset + limit
  return { items: items.slice(offset, end), nextOffset: end < items.length ? end : null }
}

function optionalFilter<T>(input: Data, name: string, parse: (value: unknown) => T | undefined) {
  if (!Object.hasOwn(input, name)) return undefined
  const value = parse(input[name])
  if (value === undefined) throw new Error('Invalid ' + name + '.')
  return value
}

function read(book: Book, input: Data, ctx: Context) {
  companyInput(input, ctx)
  if (Object.hasOwn(input, 'id')) {
    const id = opaqueId(input.id)
    if (!id || Object.keys(input).length !== 1) throw new Error('Read by id accepts only a non-empty id.')
    const records = book.terms.filter(version => version.id === id)
    if (records.length !== 1) throw new Error(records.length ? 'Ambiguous terms id.' : 'Terms id not found.')
    return describe(records[0])
  }

  const [unknown] = unknownFields(input, ['programme', 'track', 'offering', 'asOf', 'offset', 'limit'])
  if (unknown) throw new Error('Unsupported read field ' + unknown.field + '.')
  const programme = optionalFilter(input, 'programme', opaqueId)
  const selectedTrack = optionalFilter(input, 'track', track)
  const offering = optionalFilter(input, 'offering', opaqueId)
  const asOf = optionalFilter(input, 'asOf', utc)
  const pagination = page(input)
  const records = book.terms.filter(version => (
    (programme === undefined || version.programme === programme) &&
    (selectedTrack === undefined || version.track === selectedTrack) &&
    (offering === undefined || version.offering === offering)
  ))
  const dated = records.map(version => ({ version, date: utc(version.effectiveAt) ?? '' }))
    .sort((a, b) => a.date === b.date ? 0 : a.date > b.date ? -1 : 1)
  const current = new Map<string, typeof dated>()
  if (asOf) {
    for (const item of dated) {
      if (!item.date || item.date > asOf) continue
      const publishedAt = utc(field({ ...item.version }, 'publishedAt'))
      if (publishedAt && publishedAt > asOf) continue
      const key = scope(item.version)
      const latest = current.get(key)
      if (!latest) current.set(key, [item])
      else if (item.date === latest[0].date) latest.push(item)
    }
  }
  const { items, nextOffset } = pageItems(asOf ? [...current.values()].flat() : dated, pagination)
  return {
    versions: items.map(({ version }) => describe(version, (current.get(scope(version))?.length ?? 0) > 1
      ? [{ field: 'effectiveAt', reason: 'Multiple versions share this effective instant.' }]
      : [])),
    nextOffset,
  }
}

export function proposal(book: Book, input: Data, allowed: readonly string[]) {
  const { terms, issues } = validateTerms(input)
  issues.push(...unknownFields(input, allowed))
  if (!terms || issues.length) return { issues }

  const withId = book.terms.filter(version => version.id === terms.id)
  const existing = withId.at(0)
  if (existing) {
    const { terms: previous, issues: previousIssues } = inspectStored(existing)
    if (withId.length !== 1 || !previous || previousIssues.length ||
        termFields.some(name => previous[name] !== terms[name])) {
      issues.push({ field: 'id', reason: 'An existing version id cannot change.' })
    }
  } else {
    const refersToId = (record: { termsId: string }) => record.termsId === terms.id
    if (book.claims.some(refersToId) || book.partners.some(refersToId) || book.lines.some(refersToId)) {
      issues.push({ field: 'id', reason: 'Historical records already refer to this missing version.' })
    }
  }
  const timeline = book.terms.filter(version => version.id !== terms.id && scope(version) === scope(terms))
    .flatMap(version => {
      const date = utc(version.effectiveAt)
      return date ? [{ id: version.id, date }] : []
    })
  if (timeline.some(version => version.date === terms.effectiveAt)) {
    issues.push({ field: 'effectiveAt', reason: 'A different version is effective at this instant in the same scope.' })
  }
  return { terms, existing, timeline, issues }
}

function cohortFor(book: Book, input: Data) {
  if (!Object.hasOwn(input, 'cohort') && !Object.hasOwn(input, 'partnerIds')) {
    return { cohort: 'All partners in scope', partnerIds: null }
  }
  const cohort = text(field(input, 'cohort'))
  const ids = field(input, 'partnerIds')
  if (!cohort || !Array.isArray(ids) || ids.length === 0) {
    throw new Error('Supply a named cohort and a non-empty partnerIds list together.')
  }
  const known = new Set(book.partners.map(partner => partner.id))
  const partnerIds = new Set<string>()
  for (const value of ids) {
    const id = opaqueId(value)
    if (id === undefined || !known.has(id) || partnerIds.has(id)) {
      throw new Error('Each cohort partner id must be known and unique.')
    }
    partnerIds.add(id)
  }
  return { cohort, partnerIds }
}

function referralImpact(
  book: Book, terms: ProgrammeTerms, partnerIds: Set<string> | null, pagination: ReturnType<typeof page>,
) {
  const versions = new Map<string, Terms | null>()
  for (const version of book.terms) versions.set(version.id, versions.has(version.id) ? null : version)
  const claims = book.claims.filter(claim => {
    if (claim.offering !== terms.offering || (partnerIds && !partnerIds.has(claim.partnerId))) return false
    const assigned = versions.get(claim.termsId)
    return !assigned || (assigned.programme === terms.programme && assigned.track === terms.track)
  })
  const { items, nextOffset } = pageItems(claims, pagination)
  const recordedReferrals = items.map(claim => {
    const assigned = versions.get(claim.termsId)
    const assessment = assigned?.offering === claim.offering ? inspectStored(assigned) : null
    let reason = null
    let renewalDays = null
    if (!assessment) reason = 'The assigned version cannot be verified for this referral.'
    else if (!assessment.terms || assessment.issues.length) reason = 'The assigned version has unresolved terms.'
    else renewalDays = assessment.terms.renewalDays
    return {
      claimId: claim.id, partnerId: claim.partnerId, termsId: claim.termsId, occurredAt: claim.occurredAt,
      status: reason ? 'unresolved' : 'retains-assigned-terms', reason, renewalDays,
    }
  })
  return { recordedReferrals, nextOffset }
}

function preview(book: Book, input: Data, ctx: Context) {
  companyInput(input, ctx)
  const { terms, timeline, issues } = proposal(book, input, previewFields)
  if (!terms || !timeline || issues.length) return { status: 'unresolved', unresolved: issues, examples: [] }

  const { cohort, partnerIds } = cohortFor(book, input)
  const now = utc(ctx.now)
  if (!now) throw new Error('Invalid context date.')
  const previousDates = timeline.filter(version => version.date < terms.effectiveAt).map(version => version.date).sort()
  const previousDate = previousDates.at(-1)
  const nextDate = timeline.filter(version => version.date > terms.effectiveAt).map(version => version.date).sort()[0]
  const startsAt = terms.effectiveAt > now ? terms.effectiveAt : now
  const canAssign = !nextDate || startsAt < nextDate

  return {
    ...terms, status: 'ready', unresolved: [], examples: examples(terms),
    impact: {
      cohort, partnerIds: partnerIds ? [...partnerIds] : null,
      previousVersionIds: timeline.filter(version => version.date === previousDate).map(version => version.id),
      ...referralImpact(book, terms, partnerIds, page(input)),
      futureSales: {
        newAssignmentsFrom: canAssign ? startsAt : null,
        newAssignmentsBefore: nextDate ?? null,
        newReferrals: canAssign
          ? 'Qualifying sales on new referrals can use these terms when the referral is assigned this accepted version.'
          : 'A later version is already effective, so this revision has no future assignment window.',
        recordedReferrals: 'Existing referrals and their future sales stay with their assigned terms unless there is an evidenced amendment.',
        accruedEntries: 'Previously accrued entries retain their recorded terms.',
      },
    },
  }
}

function publish(book: Book, input: Data, ctx: Context) {
  if (ctx.role !== 'owner') throw new Error('Owner access required for publication.')
  companyInput(input, ctx)
  const { terms, existing, issues } = proposal(book, input, termFields)
  if (!terms || issues.length) {
    const detail = issues.map(issue => issue.field + ' — ' + issue.reason).join(' ')
    throw new Error('Unresolved programme terms. ' + detail)
  }
  if (existing) return describe(existing)

  const publishedAt = utc(ctx.now)
  const publishedBy = text(ctx.actor)
  if (!publishedAt || !publishedBy) throw new Error('Publication requires an authenticated actor and date.')
  const version = { ...terms, publishedAt, publishedBy }
  const response = describe(version)
  book.terms.push(version)
  return response
}

export const commands: Commands = {
  'programme.read': read,
  'programme.preview': preview,
  'programme.publish': publish,
}
