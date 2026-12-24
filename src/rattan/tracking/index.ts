/**
 * Company inputs (flat):
 *   tracking.issue { partnerId: 'partner-1', url: 'https://example.com/pricing',
 *                    expiresAt: '2027-01-01T00:00:00Z', requestId: 'request-1' }
 *   tracking.map_code { id: issued.id, code: 'DEMO' }
 *   tracking.inspect { saleId: 'sale-1' }
 *
 * Host-managed inputs in book.extra:
 *   tracking.targets: { url } entries with canonical HTTPS destinations.
 *   tracking.codes: { code, evidence } entries for observed eligible provider codes.
 *   tracking.checkouts: one verified { id, saleId, occurredAt, evidence,
 *     code?, linkId?, linkSource?, clickedAt?, consent?, additions?, corrections? } entry per collected sale.
 *     A later observation can add a missing code or link. It changes what stands there only with a reason,
 *     and corrections keeps the earlier record. tracking.withdrawn names the claims it takes back.
 *     The checkout adapter binds the entry to the canonical sale Fact and verifies
 *     each observed identifier. Code matching uses the adapter's exact code string.
 *     linkSource is 'checkout' for a first-party reference
 *     verified at checkout, or 'click' for a verified token with consent === true and
 *     an evidenced clickedAt. A caller-supplied identifier is never checkout evidence.
 *
 * Codes are mapped to issued links and share their expiry. Code and checkout-reference
 * observations use the verified checkout timestamp for precedence. Click tokens use
 * the observed click timestamp and the issued terms' windowDays.
 *
 * Persist changes atomically. Set Context.origin to the configured company origin
 * and route GET /r/{id} through resolve using the host clock.
 * Any browser token storage belongs to the host and requires its configured consent.
 * tracking.attributions records the sale-bound outcome and, when applicable, claimId. A checkout
 * that gained a code or a link, or was corrected, is inspected again. Both outcomes stay, and the last one counts.
 * Use that association when consuming these claims, including the canonical sale's mode.
 */
import { requireCompany } from '../access.ts'
import { joinedAt, linkTermsId, replacedTerms, termsInForce } from '../membership/levels.ts'
import { wentBack } from '../migration/went-back.ts'
import { precedences, type Book, type Claim, type Commands, type Context, type Data, type Fact, type Partner, type Terms } from '../model.ts'
import { withdrawClaim, withdrawClaims } from './correction.ts'

const dayMs = 86_400_000

type Observation = {
  kind: 'code' | 'link'
  identifier: string
  source: 'checkout-code' | 'checkout-reference' | 'click-token' | 'unknown'
  occurredAt: string
}
type Eligible = Observation & {
  status: 'eligible'
  partnerId: string
  termsId: string
  precedence: Terms['precedence']
}
type Candidate = Eligible | (Observation & { status: 'excluded'; reason: string })

function records(book: Book, key: string): Data[] {
  return book.extra[key] ?? []
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function required(value: unknown, field: string): string {
  if (!nonempty(value)) throw new Error(`Invalid ${field}`)
  return value
}

function instant(value: unknown, field: string): number {
  const text = required(value, field)
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(text)) {
    throw new Error(`Invalid ${field}`)
  }
  const time = Date.parse(text)
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 19) !== text.slice(0, 19)) {
    throw new Error(`Invalid ${field}`)
  }
  return time
}

function httpsUrl(value: unknown): URL {
  const url = required(value, 'url')
  if (!/^https:\/\//i.test(url) || /[\s\\\p{C}]/u.test(url)) throw new Error('Unsafe HTTPS URL')
  const parsed = new URL(url)
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('Unsafe HTTPS URL')
  return parsed
}

function allowedUrl(book: Book, value: unknown): string {
  const url = httpsUrl(value).href
  if (!records(book, 'tracking.targets').some(target => target.url === url)) {
    throw new Error('Redirect target is not configured. Record this exact URL first with tracking.observe kind "destination"')
  }
  return url
}

function href(ctx: Context, id: string): string {
  const site = httpsUrl(ctx.origin)
  if (site.href !== `${site.origin}/`) throw new Error('Invalid first-party origin')
  if (id === '.' || id === '..') throw new Error('Invalid tracking link ID')
  return new URL(`/r/${encodeURIComponent(id)}`, site).href
}

function requireOperator(ctx: Context): void {
  requireCompany(ctx)
  required(ctx.actor, 'actor')
}

function active(book: Book, partner: Partner, time: number): boolean {
  return instant(joinedAt(book, partner), 'partner acceptance') <= time &&
    (partner.endedAt === undefined || time < instant(partner.endedAt, 'membership ending'))
}

function insideLinkWindow(link: Data, time: number): boolean {
  return instant(link.issuedAt, 'link issuance') <= time && time < instant(link.expiresAt, 'link expiry')
}

export function activeLink(book: Book, id: string, now: string) {
  required(id, 'id')
  const time = instant(now, 'now')
  const link = records(book, 'tracking').find(record => record.id === id)
  if (!link) throw new Error('Unknown tracking link')
  if (!insideLinkWindow(link, time)) throw new Error('Tracking link is inactive or expired')
  const partner = book.partners.find(entry => entry.id === link.partnerId)
  if (!partner || !active(book, partner, time)) throw new Error('Inactive partner membership')
  return { url: allowedUrl(book, link.url), partnerId: partner.id, termsId: linkTermsId(book, partner, required(link.termsId, 'link terms'), now) }
}

export function resolve(book: Book, id: string, now: string): string {
  // Once the programme went back to its old tool the address earns nothing here, and buyers still reach the page.
  const link = records(book, 'tracking').find(record => record.id === id)
  return link && wentBack(book, link.partnerId) ? allowedUrl(book, link.url) : activeLink(book, id, now).url
}

const issue: Commands[string] = (book, input, ctx) => {
  requireOperator(ctx)
  const partnerId = required(input.partnerId, 'partnerId')
  const requestId = required(input.requestId, 'requestId')
  const url = allowedUrl(book, input.url)
  const now = instant(ctx.now, 'now')
  const expiry = instant(input.expiresAt, 'expiresAt')
  const expiresAt = new Date(expiry).toISOString()
  const links = records(book, 'tracking')
  const previous = links.find(link => link.requestId === requestId)
  if (previous) {
    if (previous.partnerId !== partnerId || previous.url !== url || previous.expiresAt !== expiresAt) {
      throw new Error('requestId already used with different link details')
    }
    return { ...previous, href: href(ctx, required(previous.id, 'id')) }
  }
  if (wentBack(book, partnerId)) throw new Error('This programme went back to its old tool, so a link made here would earn nothing. Make it in the old tool')
  if (expiry <= now) throw new Error('expiresAt must follow issuance')
  const partner = book.partners.find(entry => entry.id === partnerId)
  if (!partner || !active(book, partner, now)) throw new Error('Inactive partner membership')
  // Terms accepted ahead of their first day leave the ones before in force until then.
  const terms = book.terms.find(entry => entry.id === termsInForce(book, partner, ctx.now))
  if (!terms || instant(terms.effectiveAt, 'terms effective date') > now) {
    throw new Error('Partner has no effective terms')
  }
  // The credit rule pays agency terms for named introductions only, so such a link would look attributed and earn nothing.
  if (terms.track !== 'affiliate') {
    throw new Error('Agency terms pay for introductions, so a link under them would earn nothing. Record each introduction with claim.record, or give the partner affiliate terms for links')
  }

  const id = crypto.randomUUID()
  if (links.some(link => link.id === id)) throw new Error('Duplicate tracking ID')
  const link = { partnerId, id, url, expiresAt, requestId, termsId: terms.id, actor: ctx.actor, issuedAt: ctx.now }
  const result = { ...link, href: href(ctx, id) }
  links.push(link)
  book.extra.tracking = links
  return result
}

const mapCode: Commands[string] = (book, input, ctx) => {
  requireOperator(ctx)
  const id = required(input.id, 'id')
  const code = required(input.code, 'code')
  const links = records(book, 'tracking')
  const link = links.find(entry => entry.id === id)
  if (!link) throw new Error('Unknown tracking link')
  const linkHref = href(ctx, id)
  if (link.code === code) return { ...link, href: linkHref }
  if (link.code !== undefined || links.some(entry => entry.code === code)) {
    throw new Error('Link or promotion code already mapped')
  }
  activeLink(book, id, ctx.now)
  const observed = records(book, 'tracking.codes').find(entry => entry.code === code && nonempty(entry.evidence))
  const codeEvidence = observed?.evidence
  if (!nonempty(codeEvidence)) throw new Error('Promotion code has no eligible provider evidence. Record it first with tracking.observe kind "code"')
  const mapping = { code, codeEvidence, codeMappedAt: ctx.now, codeMappedBy: ctx.actor }
  Object.assign(link, mapping)
  return { ...link, href: linkHref }
}

function evaluate(book: Book, observation: Observation, checkoutAt: number, fact: Fact): Candidate {
  const exclude = (reason: string): Candidate => ({ ...observation, status: 'excluded', reason })
  const link = records(book, 'tracking').find(entry => observation.kind === 'code'
    ? entry.code === observation.identifier
    : entry.id === observation.identifier)
  if (!link) return exclude(observation.kind === 'code' ? 'unregistered-code' : 'unknown-link')

  const observedAt = instant(observation.occurredAt, 'attribution time')
  if (observedAt > checkoutAt) return exclude('attribution-after-checkout')
  if (checkoutAt >= instant(link.expiresAt, 'link expiry')) {
    return exclude(observation.kind === 'link' ? 'expired-link' : 'expired-code-mapping')
  }
  if (!insideLinkWindow(link, observedAt)) return exclude('link-not-yet-issued')
  if (observation.kind === 'code' && (
    !nonempty(link.codeEvidence) || observedAt < instant(link.codeMappedAt, 'code mapping date')
  )) return exclude('code-not-mapped-at-checkout')

  const partner = book.partners.find(entry => entry.id === link.partnerId)
  if (!partner || (partner.endedAt !== undefined && checkoutAt >= instant(partner.endedAt, 'membership ending'))) {
    return exclude('inactive-membership')
  }
  const termsId = linkTermsId(book, partner, required(link.termsId, 'link terms'), observation.occurredAt)
  const terms = book.terms.find(entry => entry.id === termsId)
  if (!terms || !Number.isSafeInteger(terms.windowDays) || terms.windowDays < 0 ||
      !precedences.includes(terms.precedence) ||
      instant(terms.effectiveAt, 'terms effective date') > observedAt) {
    return exclude('missing-effective-terms')
  }
  if (terms.offering !== fact.offering) return exclude('offering-mismatch')
  if ((checkoutAt - observedAt) / dayMs > terms.windowDays) return exclude('outside-attribution-window')

  return { ...observation, status: 'eligible', partnerId: partner.id, termsId: terms.id, precedence: terms.precedence }
}

function consider(book: Book, checkout: Data, occurredAt: string, fact: Fact): Candidate[] {
  const checkoutAt = instant(occurredAt, 'checkout time')
  const candidates: Candidate[] = []
  if (checkout.code !== undefined) {
    const identifier = required(checkout.code, 'checkout code')
    candidates.push(evaluate(book, { kind: 'code', identifier, occurredAt, source: 'checkout-code' }, checkoutAt, fact))
  }
  if (checkout.linkId !== undefined) {
    const identifier = required(checkout.linkId, 'checkout link ID')
    const reference: Observation = { kind: 'link', identifier, occurredAt, source: 'checkout-reference' }
    if (checkout.linkSource === 'checkout') {
      candidates.push(evaluate(book, reference, checkoutAt, fact))
    } else if (checkout.linkSource === 'click' && checkout.consent === true && nonempty(checkout.clickedAt)) {
      candidates.push(evaluate(book, {
        ...reference, source: 'click-token', occurredAt: checkout.clickedAt,
      }, checkoutAt, fact))
    } else {
      const source = checkout.linkSource === 'click' ? 'click-token' : 'unknown'
      const reason = source === 'click-token' && checkout.consent !== true
        ? 'click-consent-unverified'
        : 'link-evidence-unverified'
      candidates.push({ ...reference, source, status: 'excluded', reason })
    }
  }
  return candidates
}

const codeBeforeLink = ({ precedence }: Eligible) => precedence === 'code' || precedence === 'introduction-code-link'

function choose(candidates: Candidate[]): { winner?: Eligible; reason: string } {
  const code = candidates.find(candidate => candidate.kind === 'code' && candidate.status === 'eligible')
  const link = candidates.find(candidate => candidate.kind === 'link' && candidate.status === 'eligible')
  if (code?.status !== 'eligible' || link?.status !== 'eligible') {
    const winner = code?.status === 'eligible' ? code : link?.status === 'eligible' ? link : undefined
    if (winner) return { winner, reason: 'one-eligible-source' }
    return { reason: candidates.length ? 'no-eligible-source' : 'no-identifier' }
  }
  if (code.precedence === 'first' && link.precedence === 'first') {
    const codeAt = Date.parse(code.occurredAt)
    const linkAt = Date.parse(link.occurredAt)
    if (codeAt !== linkAt) return { winner: codeAt < linkAt ? code : link, reason: 'first-precedence' }
  }
  if (code.partnerId === link.partnerId && code.termsId === link.termsId) {
    return { winner: code, reason: 'identifiers-agree' }
  }
  // An introduction still ranks ahead of this code when claim.resolve compares every claim.
  if (codeBeforeLink(code) && codeBeforeLink(link)) return { winner: code, reason: 'code-precedence' }
  if (code.precedence !== link.precedence) return { reason: 'conflicting-precedence' }
  return { reason: code.precedence === 'first' ? 'first-precedence-tie' : 'no-tracking-precedence' }
}

const inspect: Commands[string] = (book, input, ctx) => {
  requireOperator(ctx)
  const saleId = required(input.saleId, 'saleId')
  const outcomes = records(book, 'tracking.attributions')
  const previous = outcomes.filter(outcome => outcome.saleId === saleId).at(-1)
  const checkouts = records(book, 'tracking.checkouts').filter(checkout => checkout.saleId === saleId)
  const additions = (checkouts[0]?.additions ?? []) as Data[]
  const corrections = ((checkouts[0]?.corrections ?? []) as Data[]).length
  const answered = previous && (previous.additions ?? 0) === additions.length && (previous.corrections ?? 0) === corrections ? previous : undefined
  // A version that did not know the order of credit in these terms left the sale without a partner. That is looked at again.
  const unknownTerms = answered?.claimId === null && (answered.candidates as Candidate[]).some(row => row.status === 'excluded' && row.reason === 'missing-effective-terms')
  // So is a claim an earlier version recorded under terms its partner had already replaced, unless the company credited it by hand.
  const outdated = answered?.claimId ? book.claims.find(claim => claim.id === answered.claimId && replacedTerms(book, claim) &&
    !book.decisions.some(row => row.claimId === claim.id)) : undefined
  if (answered && !unknownTerms && !outdated) return structuredClone(answered)

  const sale = book.facts.find(fact => fact.id === saleId && fact.saleId === saleId && fact.kind === 'sale')
  if (!sale || !Number.isSafeInteger(sale.cents) || sale.cents <= 0 || !nonempty(sale.evidence)) {
    return { saleId, status: 'unattributed', reason: 'no-evidenced-paid-sale', candidates: [] }
  }
  required(sale.customer, 'sale customer')
  required(sale.offering, 'sale offering')
  const [checkout, additionalCheckout] = checkouts
  if (!checkout || additionalCheckout) {
    return {
      saleId, candidates: [],
      status: checkouts.length ? 'unresolved' : 'unattributed',
      reason: checkouts.length ? 'multiple-checkout-records' : 'no-verified-checkout',
      checkouts: checkouts.map(entry => ({
        id: required(entry.id, 'checkout ID'), evidence: required(entry.evidence, 'checkout evidence'),
      })),
    }
  }
  const occurredAt = required(checkout.occurredAt, 'checkout time')
  if (instant(occurredAt, 'checkout time') > instant(sale.occurredAt, 'sale time')) {
    throw new Error('Checkout occurs after the collected sale')
  }

  const checkoutId = required(checkout.id, 'checkout ID')
  const evidence = required(checkout.evidence, 'checkout evidence')
  const candidates = consider(book, checkout, occurredAt, sale)
  const { winner, reason } = choose(candidates)
  if (answered && !winner) return structuredClone(answered)
  // The same partner by the same means keeps the claim it has.
  const before = winner && previous?.claimId ? book.claims.find(claim => claim.id === previous.claimId) : undefined
  const standing = before && before.partnerId === winner?.partnerId && before.kind === winner.kind && before.termsId === winner.termsId && before.occurredAt === winner.occurredAt
  const eligibleCount = candidates.filter(candidate => candidate.status === 'eligible').length
  const outcome = {
    saleId, checkoutId, evidence, occurredAt, mode: sale.mode, candidates, reason,
    actor: ctx.actor, inspectedAt: new Date(instant(ctx.now, 'now')).toISOString(),
    status: winner ? 'attributed' : eligibleCount > 1 ? 'unresolved' : 'unattributed',
    claimId: winner ? standing ? before.id : crypto.randomUUID() : null,
    ...additions.length && { additions: additions.length },
    ...corrections && { corrections },
  }
  if (corrections) withdrawClaims(book, checkout, outcomes.filter(row => row.saleId === saleId), outcome.claimId, ctx)
  if (outdated && outcome.claimId !== outdated.id) withdrawClaim(book, outdated.id, saleId, ctx)

  if (winner && outcome.claimId && !standing) {
    if (book.claims.some(claim => claim.id === outcome.claimId)) throw new Error('Duplicate claim ID')
    const claim: Claim = {
      id: outcome.claimId, partnerId: winner.partnerId, customer: sale.customer, offering: sale.offering,
      kind: winner.kind, occurredAt: winner.occurredAt, actor: ctx.actor, termsId: winner.termsId,
      evidence: String(additions.find(row => (row.data as Data)[winner.kind === 'code' ? 'code' : 'linkId'] === winner.identifier)?.evidence ?? evidence),
    }
    book.claims.push(claim)
  }
  outcomes.push(outcome)
  book.extra['tracking.attributions'] = outcomes
  return structuredClone(outcome)
}

export const commands: Commands = {
  'tracking.issue': issue,
  'tracking.map_code': mapCode,
  'tracking.inspect': inspect,
}
