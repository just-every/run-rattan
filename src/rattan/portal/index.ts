/**
 * PARTNER-003. Example publication input for portal.preview and portal.publish_material
 * { kind: 'asset', id: 'launch-kit', version: 'v1', title: 'Launch kit',
 *   source: 'Product marketing asset register', url: 'https://example.com/partners/launch.zip' }
 *
 * Use kind 'product_fact' with text and an explicit supported boolean, or kind 'disclosure'
 * with suggested text. Source is a partner-shareable reference supplied by the owner.
 * Optional partnerId and termsId narrow the audience. Supply expectedVersion for replacements.
 * Use kind 'settings' with version, brandName, optional logoUrl, disputeEmail and
 * statementSharing ('summary' or 'detail'). Detail adds saleId, basis, sourced reason
 * and the partner's own claimId, so each amount traces to its introduction.
 *
 * Company operators select a partner view with { partnerId: 'agency-1', role: 'finance' }.
 * Partner calls may send {}. An optional statementId selects one finance statement.
 * Statements default to summary sharing. Finance shows live entries and recorded receipt
 * statuses. Ended contacts with current grants retain historical access.
 * For partnerView(), the host must authenticate and authorize the current contact first.
 * Render values as text and gate statement links with the same authorization as the view.
 */
import { isCompany } from '../access.ts'
import type { Book, Commands, Context, Data, Partner } from '../model.ts'
import { kit, preparePublication } from './materials.ts'
import { financeView } from './statements.ts'
import { date, isHttpsUrl, isId, millis, nonempty, optionalId } from './validation.ts'

type Role = 'sales' | 'finance'
type ClaimStatus = 'recorded' | 'not_credited' | 'unresolved' | 'credited'

function isRole(value: unknown): value is Role {
  return value === 'sales' || value === 'finance'
}

function unavailable(): never {
  throw new Error('Partner view unavailable')
}

function findPartner(book: Book, partnerId: unknown): Partner {
  if (!isId(partnerId)) return unavailable()
  const [partner, duplicate] = book.partners.filter(item => item.id === partnerId)
  if (!partner || duplicate) return unavailable()
  return partner
}

function visibleTerms(book: Book, partner: Partner, role: Role) {
  const terms = book.terms.find(item => item.id === partner.termsId)
  if (!terms) return null
  const { id, programme, track, offering, effectiveAt, windowDays, disclosure, precedence } = terms
  return {
    id, programme, track, offering, effectiveAt, windowDays, disclosure, precedence,
    ...(role === 'finance' ? {
      holdDays: terms.holdDays,
      renewalDays: terms.renewalDays,
      rateBps: terms.rateBps,
      bounty: terms.bounty,
      minimum: terms.minimum,
      bountyRefund: terms.bountyRefund,
    } : {}),
  }
}

function trackingLinks(book: Book, partnerId: string, now: number) {
  const links = []
  for (const { partnerId: owner, id, url, code, expiresAt, sharedUrl } of book.extra.tracking ?? []) {
    if (owner !== partnerId || !isId(id) || !isHttpsUrl(url) ||
        typeof expiresAt !== 'string' || !(millis(expiresAt) > now)) continue
    links.push({ id, url, expiresAt, ...(nonempty(code) ? { code } : {}), ...(isHttpsUrl(sharedUrl) ? { sharedUrl } : {}) })
  }
  return links
}

function visibleClaims(book: Book, partnerId: string, now: number, shareSales: boolean) {
  const ownClaims = book.claims.filter(claim =>
    claim.partnerId === partnerId && millis(claim.occurredAt) <= now)
  const outcomes = new Map(ownClaims.map(claim => [claim.id, {
    claim, status: 'recorded' as ClaimStatus, saleIds: [] as string[],
  }]))
  const liveSales = new Map(book.facts.filter(fact =>
    fact.kind === 'sale' && fact.cents > 0 && fact.mode === 'live' && fact.id === fact.saleId &&
    millis(fact.occurredAt) <= now).map(fact => [fact.id, fact]))

  const decisions = new Map<string, { claimId: string | null; considered: Set<string> }>()
  for (const { saleId, claimId, considered } of book.decisions) {
    if (!liveSales.has(saleId)) continue
    const review = decisions.get(saleId) ?? { claimId, considered: new Set<string>() }
    // Conflicting decisions have no trusted order or revision in the shared model.
    if (review.claimId !== claimId) review.claimId = null
    for (const id of considered) review.considered.add(id)
    if (claimId !== null) review.considered.add(claimId)
    decisions.set(saleId, review)
  }

  for (const [saleId, { claimId, considered }] of decisions) {
    const sale = liveSales.get(saleId)!
    for (const id of considered) {
      const own = outcomes.get(id)
      if (!own) continue
      // Match claim.explain's scope even when this claim earned no commission.
      if (shareSales && own.claim.customer === sale.customer && own.claim.offering === sale.offering) {
        own.saleIds.push(saleId)
      }
      if (own.status === 'credited') continue
      if (id === claimId) own.status = 'credited'
      else if (claimId === null) own.status = 'unresolved'
      else if (own.status === 'recorded') own.status = 'not_credited'
    }
  }

  return ownClaims.map(({ id, kind, offering, occurredAt, termsId }) => {
    const { status, saleIds } = outcomes.get(id)!
    return { id, kind, offering, occurredAt, termsId, status, ...(shareSales ? { saleIds } : {}) }
  })
}

function buildView(book: Book, partner: Partner, role: Role, now: number) {
  const active = partner.endedAt === undefined || millis(partner.endedAt) > now
  const { materials, brand, dispute, statementSharing } = kit(book, partner.id, partner.termsId, active, now)

  return {
    partnerId: partner.id,
    partnerName: partner.name,
    role,
    membership: { termsId: partner.termsId, acceptedAt: partner.acceptedAt, endedAt: partner.endedAt ?? null },
    terms: visibleTerms(book, partner, role),
    brand,
    dispute,
    materials,
    links: active ? trackingLinks(book, partner.id, now) : [],
    claims: visibleClaims(book, partner.id, now, role === 'finance' && statementSharing === 'detail'),
    ...(role === 'finance' ? { finance: financeView(book, partner.id, statementSharing, now) } : {}),
  }
}

export function partnerView(book: Book, partnerId: string, role: Role, now: string) {
  if (!isRole(role)) return unavailable()
  return buildView(book, findPartner(book, partnerId), role, millis(date(now, 'now')))
}

function readPartnerView(book: Book, input: Data, ctx: Context): object {
  const { partnerId, role, statementId } = { ...input }
  if (Object.keys(input).some(field => field !== 'partnerId' && field !== 'role' && field !== 'statementId')) {
    throw new Error('Unexpected partner view field')
  }

  if (isCompany(ctx)) {
    if (!isRole(role)) return unavailable()
    return readScope(findPartner(book, partnerId), role)
  }
  if (!isRole(ctx.role) || (role !== undefined && role !== ctx.role) ||
      (partnerId !== undefined && partnerId !== ctx.partnerId) || !nonempty(ctx.actor)) return unavailable()

  const partner = findPartner(book, ctx.partnerId)
  const email = ctx.actor.toLowerCase()
  const roles = new Set(partner.contacts.filter(contact => contact.email.toLowerCase() === email)
    .map(contact => contact.role))
  if (roles.size !== 1 || !roles.has(ctx.role)) return unavailable()
  return readScope(partner, ctx.role)

  function readScope(partner: Partner, role: Role): object {
    if (statementId !== undefined && role !== 'finance') return unavailable()
    const id = optionalId(statementId, 'statementId')
    const view = buildView(book, partner, role, millis(date(ctx.now, 'now')))
    if (id === undefined) return view
    return view.finance?.statements.find(statement => statement.id === id) ?? unavailable()
  }
}

export const commands: Commands = {
  'portal.preview': (book, input, ctx) => preparePublication(book, input, ctx, false),
  'portal.publish_material': (book, input, ctx) => preparePublication(book, input, ctx, true),
  'portal.read_partner_view': readPartnerView,
}
