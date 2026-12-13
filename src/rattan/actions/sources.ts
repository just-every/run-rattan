import type { Book, Context, Data, Terms } from '../model.ts'
import { choice, field, object, optionalText, strings, text, utc } from './validation.ts'

const kinds = ['introduction', 'settlement_exception', 'materials', 'promotion', 'follow_up'] as const
const acts = ['attestation', 'assent', 'first_person_statement', 'provider_reserved'] as const
const proofs = ['delivery', 'finance_resolution', 'resolution'] as const
const observations = [
  'contact_checked', 'contributed', 'submitted', 'unknown', 'failed', 'absent',
  'verified', 'acknowledged', 'note',
] as const

export type Reservation = {
  act: typeof acts[number]
  actor: string
  channel: string
  step: string
  reason: string
  evidence: string
}

export function matching<T extends { id: string }>(rows: readonly T[], id: string): T | undefined {
  const matches = rows.filter(row => row.id === id)
  if (matches.length > 1) throw new Error('Duplicate source record ID')
  return matches[0]
}

function source(book: Book, namespace: string, id: string): Data {
  const rows = book.extra[namespace] ?? []
  const matches = rows.map(object).filter(row => field(row, 'id') === id)
  if (matches.length !== 1) throw new Error(`Expected one current ${namespace} record`)
  return matches[0]!
}

export function readPlan(book: Book, id: string) {
  const row = source(book, 'actions.plans', id)
  const kind = choice(row, 'kind', kinds)
  const disposition = choice(row, 'disposition', ['allowed', 'banned', 'blocked'])
  const proof = choice(row, 'proof', proofs)
  if ((kind === 'settlement_exception') !== (proof === 'finance_resolution') ||
      (kind === 'introduction' && proof !== 'delivery')) throw new Error('Invalid action completion proof')
  const audience = strings(row, 'audience')
  if (!audience.length) throw new Error('Action requires a named audience')
  const claimId = optionalText(row, 'claimId')
  const batchId = optionalText(row, 'batchId')
  if ((kind === 'introduction' && !claimId) || (kind === 'settlement_exception') !== !!batchId ||
      (batchId && claimId)) throw new Error('Invalid action subject')
  let reserved: Reservation | null = null
  const channel = disposition === 'allowed' ? text(row, 'channel') : null
  if (disposition === 'allowed' && field(row, 'reservedAct') !== undefined) {
    reserved = {
      act: choice(row, 'reservedAct', acts),
      actor: text(row, 'reservedActor'),
      channel: text(row, 'reservedChannel'),
      step: text(row, 'reservedStep'),
      reason: text(row, 'reservedReason'),
      evidence: text(row, 'reservedEvidence'),
    }
  }
  return {
    id, kind, disposition, channel, audience, claimId: claimId ?? null, batchId: batchId ?? null, proof, reserved,
    revision: text(row, 'revision'),
    partnerId: text(row, 'partnerId'),
    purpose: text(row, 'purpose'),
    dueAt: utc(row, 'dueAt'),
    validUntil: utc(row, 'validUntil'),
    authorityEvidence: text(row, 'authorityEvidence'),
    reason: disposition === 'allowed' ? null : text(row, 'reason'),
    factIds: strings(row, 'factIds'),
    materialIds: strings(row, 'materialIds'),
  }
}

export type Plan = ReturnType<typeof readPlan>

function link(row: Data): string {
  const value = text(row, 'url')
  if (!/^https:\/\//i.test(value) || /[\s\\\u0000-\u001f\u007f]/u.test(value)) {
    throw new Error('Invalid material URL')
  }
  const url = new URL(value)
  if (!url.hostname || url.username || url.password) throw new Error('Invalid material URL')
  return value
}

export function materialsFor(book: Book, plan: Plan, terms: Terms[], now: string) {
  return plan.materialIds.map(id => {
    const row = source(book, 'actions.materials', id)
    const partnerId = optionalText(row, 'partnerId')
    const termsId = text(row, 'termsId')
    if ((partnerId !== undefined && partnerId !== plan.partnerId) || !terms.some(term => term.id === termsId)) {
      throw new Error('Material is outside the action scope')
    }
    const retired = field(row, 'retired')
    if (retired !== undefined && typeof retired !== 'boolean') throw new Error('Invalid material retired flag')
    const current = !retired && utc(row, 'validUntil') > now
    return { id, termsId, current, url: current ? link(row) : null, evidence: text(row, 'evidence'),
      facts: current ? strings(row, 'facts') : [] }
  })
}

export function subjectFor(book: Book, plan: Plan, now: string) {
  const partner = matching(book.partners, plan.partnerId)
  if (!partner) throw new Error('Missing action partner')
  const active = !partner.endedAt || Date.parse(partner.endedAt) > Date.parse(now)
  const claim = plan.claimId ? matching(book.claims, plan.claimId) : undefined
  if (plan.claimId && (!claim || claim.partnerId !== partner.id || !claim.evidence ||
      (plan.kind === 'introduction' && claim.kind !== 'introduction'))) {
    throw new Error('Action requires an evidenced claim in scope')
  }

  const batch = plan.batchId ? matching(book.batches, plan.batchId) : undefined
  if (plan.batchId && (!batch || batch.partnerId !== partner.id || batch.mode !== 'live' || !batch.lineIds.length)) {
    throw new Error('Action requires a live batch in scope')
  }
  const lines = (batch?.lineIds ?? []).map(id => {
    const line = matching(book.lines, id)
    if (!line || line.partnerId !== partner.id || line.mode !== batch?.mode) {
      throw new Error('Batch line is outside the action scope')
    }
    return line
  })
  const termsIds = new Set(batch ? lines.map(line => line.termsId) : [claim?.termsId ?? partner.termsId])
  const terms = [...termsIds].map(id => {
    const term = matching(book.terms, id)
    if (!term || Date.parse(term.effectiveAt) > Date.parse(now) ||
        (claim && claim.offering !== term.offering)) throw new Error('Missing applicable action terms')
    return term
  })

  const batchFactIds = new Set(lines.flatMap(line => [line.factId, line.saleId]))
  const facts = plan.factIds.map(id => {
    const fact = matching(book.facts, id)
    const inClaim = claim && fact?.customer === claim.customer && fact.offering === claim.offering
    const inBatch = batch && (batchFactIds.has(id) || (fact && batchFactIds.has(fact.saleId)))
    if (!fact || fact.mode !== 'live' || !fact.evidence || (!inClaim && !inBatch) ||
        (fact.kind === 'sale' && fact.id !== fact.saleId)) throw new Error('Fact is outside the action scope')
    return fact
  })
  const receipts = batch ? book.receipts.filter(receipt => receipt.batchId === batch.id) : []
  return { partner: { id: partner.id, name: partner.name, active, evidence: partner.evidence }, claim: claim ?? null,
    batch: batch ?? null, terms, facts, receipts }
}

export function readEvidence(book: Book, id: string, now: string) {
  const row = source(book, 'actions.evidence', id)
  const kind = choice(row, 'kind', observations)
  const observedAt = utc(row, 'observedAt')
  if (observedAt > now) throw new Error('Action evidence is from the future')
  return {
    id, kind, observedAt,
    caseId: text(row, 'caseId'),
    revision: text(row, 'revision'),
    reference: text(row, 'reference'),
    attemptId: optionalText(row, 'attemptId') ?? null,
    actor: optionalText(row, 'actor') ?? null,
    proof: kind === 'verified' ? choice(row, 'proof', proofs) : null,
    contact: kind === 'contact_checked' ? choice(row, 'contact', ['clear', 'blocked']) : null,
    validUntil: kind === 'contact_checked' ? utc(row, 'validUntil') : null,
  }
}

export type Observation = ReturnType<typeof readEvidence>

export function isPartnerContact(
  book: Book, partnerId: string, kind: Plan['kind'], actor: string, now: string, ctx?: Context,
): boolean {
  const partner = matching(book.partners, partnerId)
  const role = kind === 'settlement_exception' ? 'finance' : 'sales'
  return !!partner && (!partner.endedAt || Date.parse(partner.endedAt) > Date.parse(now)) &&
    (!ctx || (ctx.partnerId === partnerId && ctx.role === role && ctx.actor === actor)) &&
    partner.contacts.some(contact => contact.role === role && contact.email === actor)
}
