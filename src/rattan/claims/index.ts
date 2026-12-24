/**
 * PARTNER-005 named introductions and deal registration.
 *
 * Example claim.record input for an account-only submission:
 * { id: 'reg-21', partnerId: 'agency-4', customer: 'Example Co', offering: 'Pro',
 *   kind: 'registration', occurredAt: '2026-02-10T10:00:00Z',
 *   actor: 'rep@example.test', evidence: 'partner-portal/submission-21' }
 *
 * claim.draft omits evidence and can omit occurredAt when preparing an
 * introduction. Optional flat details on both tools are context, work
 * ('vendor' or 'partner'), assignedActor and dueAt (company only), and
 * contactConsent ('account_only', 'share' or 'outreach'). Both contact scopes
 * require contactEmail and contactConsentEvidence from the named submitter,
 * with optional contactName. Only 'outreach' permits delegated contact.
 * Use account-level context and source references.
 * Keep private data out of free text.
 *
 * The company records status with claim.record { id, claimId, status, occurredAt,
 * evidence } and optionally assignedActor and dueAt. A 'stage' event takes
 * stage. A 'transport' event takes sender, transportRef and transportStatus.
 * Statuses describe evidenced outcomes and carry their original occurrence time.
 * 'declined' alone leaves credit unchanged. Add exclusion ('self_referral' or
 * 'existing_opportunity') and since, the UTC time the partner came to own the
 * customer or the company's own opportunity opened, at or before the claim.
 * To undo a mistaken exclusion record status 'acknowledged' with reinstates set
 * to its id. After either, run claim.resolve for every sale to that customer for
 * the offering, renewals included, then commission.reconcile.
 *
 * claim.link_crm { claimId } prepares an evidenced qualified claim for delivery.
 * After authorized delivery and a separate CRM read, call with { claimId,
 * externalRef, deliveryEvidence, readBackRef, readBackEvidence, readBackAt }.
 * The host authorizes each external operation and verifies the provenance
 * of the delivery and read-back evidence. The CRM delivery key is claimId.
 * claim.read_crm { claimId } reads current state and history without preparing.
 * To withdraw use claim.link_crm { claimId, action: 'withdraw', expectedRef,
 * reason }. To correct use action 'correct' with the withdrawn expectedRef,
 * a reason and the complete fresh evidence set above.
 * Partner-scoped callers use host-issued IDs and can record only their own
 * introductions or registrations as verified sales contacts.
 */
import { isCompany, requireCompany, withinLimit } from '../access.ts'
import { countsFrom, recordExclusion, withdrawExclusion } from '../decision/policy.ts'
import { joinedAt, termsInForce } from '../membership/levels.ts'
import type { Book, Claim, Commands, Context, Data } from '../model.ts'
import { choice, email, fields, observedAt, sameFields, text, utc, value } from './input.ts'

const drafts = 'claims.drafts'
const submissions = 'claims.submissions'
const milestones = 'claims.milestones'
const crm = 'claims.crm'
const crmHistory = 'claims.crmHistory'

const baseFields = ['id', 'partnerId', 'customer', 'offering', 'kind', 'occurredAt', 'actor', 'termsId']
const contactFields = ['contactEmail', 'contactName', 'contactConsent', 'contactConsentEvidence']
const detailFields = ['context', 'work', 'assignedActor', 'dueAt', ...contactFields]
const crmFields = ['externalRef', 'deliveryEvidence', 'readBackRef', 'readBackEvidence', 'readBackAt']

function rows(book: Book, key: string): Data[] {
  return book.extra[key] ?? []
}

function append(book: Book, key: string, row: Data): void {
  (book.extra[key] ??= []).push(row)
}

function claimById(book: Book, id: string): Claim {
  const claim = book.claims.find(row => row.id === id)
  if (!claim) throw new Error('Recorded claim required')
  return claim
}

function assignment(input: Data, ctx: Context): Data {
  const result: Data = {}
  if (value(input, 'assignedActor') !== undefined || value(input, 'dueAt') !== undefined) requireCompany(ctx)
  if (value(input, 'assignedActor') !== undefined) result.assignedActor = email(input, 'assignedActor')
  if (value(input, 'dueAt') !== undefined) result.dueAt = utc(input, 'dueAt')
  return result
}

function details(input: Data, ctx: Context): Data {
  const result = assignment(input, ctx)
  if (value(input, 'context') !== undefined) result.context = text(input, 'context')
  if (value(input, 'work') !== undefined) result.work = choice(input, 'work', ['vendor', 'partner'])
  const consent = value(input, 'contactConsent') === undefined
    ? 'account_only'
    : choice(input, 'contactConsent', ['account_only', 'share', 'outreach'])
  result.contactConsent = consent
  if (consent === 'account_only') {
    if (['contactEmail', 'contactName', 'contactConsentEvidence'].some(key => value(input, key) !== undefined)) {
      throw new Error('Contact details require evidenced consent')
    }
  } else {
    result.contactEmail = email(input, 'contactEmail')
    result.contactConsentEvidence = text(input, 'contactConsentEvidence')
    if (value(input, 'contactName') !== undefined) result.contactName = text(input, 'contactName')
  }
  return result
}

function expiresAt(book: Book, termsId: string, occurredAt: string): string {
  const terms = book.terms.find(row => row.id === termsId)
  if (!terms || !Number.isSafeInteger(terms.windowDays) || terms.windowDays < 0) {
    throw new Error('Accepted terms with an eligibility window are required')
  }
  const expiry = new Date(Date.parse(occurredAt) + terms.windowDays * 86_400_000)
  if (!Number.isFinite(expiry.getTime())) throw new Error('Eligibility window is out of range')
  return expiry.toISOString()
}

function submit(book: Book, input: Data, ctx: Context, draft: boolean): Data {
  fields(input, draft ? [...baseFields, ...detailFields] : [...baseFields, ...detailFields, 'evidence'])
  withinLimit(input, ctx)
  const partnerId = text(input, 'partnerId')
  const actor = email(input, 'actor')
  const occurredAt = draft && value(input, 'occurredAt') === undefined
    ? undefined
    : observedAt(input, 'occurredAt', ctx.now)
  const partner = book.partners.find(row => row.id === partnerId)
  const scopedSales = ctx.role === 'sales' && ctx.partnerId === partnerId && ctx.actor === actor
  // The company holds the evidence of who introduced the customer, and in a small agency that person also reads the statements.
  if ((!isCompany(ctx) && !scopedSales) || !partner?.contacts.some(
    contact => (isCompany(ctx) || contact.role === 'sales') && contact.email === actor,
  )) throw new Error('Verified sales contact for this membership required, or any of its contacts when the company records the evidence')
  const endedAt = partner.endedAt === undefined ? Infinity : Date.parse(partner.endedAt)
  const submittedAt = Date.parse(occurredAt ?? ctx.now)
  if (!(submittedAt >= Date.parse(joinedAt(book, partner)) && submittedAt < endedAt) ||
      (scopedSales && !(Date.parse(ctx.now) < endedAt))) {
    throw new Error('Membership was not active for this submission')
  }

  const id = text(input, 'id')
  const customer = text(input, 'customer')
  const offering = text(input, 'offering')
  const kind = choice(input, 'kind', ['introduction', 'registration'])
  const extra = details(input, ctx)
  const previous = book.claims.find(row => row.id === id)
  const prepared = rows(book, drafts).find(row => row.id === id)
  const existing = previous ?? prepared
  if (existing && (existing.partnerId !== partnerId || existing.actor !== actor)) {
    throw new Error('Claim ID is already in use')
  }
  const termsId = previous?.termsId ?? termsInForce(book, partner, occurredAt ?? ctx.now, { track: 'agency', offering })
  if (value(input, 'termsId') !== undefined && text(input, 'termsId') !== termsId) {
    throw new Error('termsId does not match the membership terms')
  }
  // The credit rule pays affiliate terms for links and codes only, so such a claim would be approved and earn nothing.
  if (!existing && book.terms.find(row => row.id === termsId)?.track === 'affiliate') {
    throw new Error('Affiliate terms pay for links and codes, so a named claim under them would earn nothing. If the link or code of a sale got lost, record it with tracking.observe kind checkout and the evidence you have')
  }
  const identity = { id, partnerId, actor, customer, offering, kind }
  const sameDetails = (saved: Data): boolean =>
    detailFields.every(key => Object.is(value(saved, key), value(extra, key)))

  if (draft) {
    if (previous) throw new Error('Claim ID is already in use')
    const data = { ...identity, ...extra, termsId, preparedBy: ctx.actor }
    if (prepared) {
      if (!sameFields(prepared, data) || !sameDetails(prepared) || prepared.occurredAt !== occurredAt) {
        throw new Error('Claim ID is already in use')
      }
      return { ...prepared }
    }
    const terms = book.terms.find(row => row.id === termsId)
    if (!terms) throw new Error('Accepted terms required')
    const row = {
      ...data, status: 'draft', preparedAt: ctx.now, disclosure: terms.disclosure,
      ...(occurredAt === undefined ? {} : { occurredAt, expiresAt: expiresAt(book, termsId, occurredAt) }),
    }
    append(book, drafts, row)
    return { ...row }
  }

  if (occurredAt === undefined) throw new Error('occurredAt is required')
  const evidence = text(input, 'evidence')
  const claim: Claim = { ...identity, occurredAt, termsId, evidence }
  const data = { ...claim, ...extra, recordedBy: ctx.actor }
  if (previous) {
    const saved = rows(book, submissions).find(row => row.id === id)
    if (!sameFields({ ...previous }, { ...claim }) || !saved ||
        !sameFields(saved, data) || !sameDetails(saved)) throw new Error('Claim ID is already in use')
    return { ...saved }
  }
  if (prepared && !sameFields(prepared, identity)) throw new Error('Claim ID is already in use')
  const row = {
    ...data, status: 'recorded', recordedAt: ctx.now, expiresAt: expiresAt(book, termsId, occurredAt),
  }
  book.claims.push(claim)
  append(book, submissions, row)
  return { ...row }
}

function milestone(book: Book, input: Data, ctx: Context): Data {
  requireCompany(ctx)
  fields(input, [
    'id', 'claimId', 'status', 'occurredAt', 'evidence', 'assignedActor', 'dueAt',
    'stage', 'sender', 'transportRef', 'transportStatus', 'exclusion', 'since', 'reinstates',
  ])
  const id = text(input, 'id')
  const claim = claimById(book, text(input, 'claimId'))
  const occurredAt = observedAt(input, 'occurredAt', ctx.now)
  if (Date.parse(occurredAt) < Date.parse(claim.occurredAt)) throw new Error('Milestone predates the claim')
  const status = choice(input, 'status', [
    'acknowledged', 'qualified', 'declined', 'expired', 'stage', 'won', 'lost', 'transport',
  ])
  const record: Data = {
    id, claimId: claim.id, status, occurredAt, evidence: text(input, 'evidence'),
    recordedBy: ctx.actor, ...assignment(input, ctx),
  }
  if (status === 'stage') record.stage = text(input, 'stage')
  if (status === 'transport') {
    const submission = rows(book, submissions).find(row => row.id === claim.id)
    if (submission?.contactConsent !== 'outreach') throw new Error('Evidenced outreach consent required')
    record.sender = email(input, 'sender')
    record.transportRef = text(input, 'transportRef')
    record.transportStatus = choice(input, 'transportStatus', ['submitted', 'acknowledged', 'failed', 'unknown'])
  }
  if (status === 'declined' && value(input, 'exclusion') !== undefined) {
    record.exclusion = choice(input, 'exclusion', ['self_referral', 'existing_opportunity'])
    record.since = observedAt(input, 'since', ctx.now)
    if (Date.parse(text(record, 'since')) > Date.parse(countsFrom(book, claim))) {
      throw new Error('since must be at or before the claim, or the claim stays eligible')
    }
  }
  if (status === 'acknowledged' && value(input, 'reinstates') !== undefined) record.reinstates = text(input, 'reinstates')
  if (Object.keys(input).some(key => !Object.hasOwn(record, key))) throw new Error('Unexpected milestone field')
  const previous = rows(book, milestones).find(row => row.id === id)
  if (previous) {
    const { recordedAt: _, ...saved } = previous
    if (!sameFields(saved, record) || !sameFields(record, saved)) throw new Error('Milestone ID is already in use')
    return { ...previous }
  }
  const row = { ...record, recordedAt: ctx.now }
  const finding = { id, evidence: record.evidence, recordedBy: ctx.actor, recordedAt: ctx.now }
  if (record.exclusion) recordExclusion(book, claim, { ...finding, kind: record.exclusion, occurredAt: record.since })
  if (record.reinstates) withdrawExclusion(book, claim, text(record, 'reinstates'), { ...finding, occurredAt })
  append(book, milestones, row)
  return { ...row }
}

function qualification(book: Book, id: string): Data {
  let latest: Data | undefined
  for (const row of rows(book, milestones)) {
    if (row.claimId !== id || typeof row.occurredAt !== 'string' ||
        (row.status !== 'qualified' && row.status !== 'declined' && row.status !== 'expired')) continue
    if (!latest || Date.parse(row.occurredAt) >= Date.parse(text(latest, 'occurredAt'))) latest = row
  }
  if (latest?.status !== 'qualified') throw new Error('An evidenced qualification is required')
  return latest
}

// v0.1.9 reads the first claims.crm row and prepares contact material if
// absent. Keep exactly one current row there, even during withdrawal.
export function linkHistory(book: Book, claimId: string): Data[] {
  const history = rows(book, crmHistory).filter(row => row.claimId === claimId)
  return history.length ? history : rows(book, crm).filter(row => row.claimId === claimId)
}

function readCrm(book: Book, input: Data, ctx: Context): Data {
  requireCompany(ctx)
  fields(input, ['claimId'])
  const { id: claimId } = claimById(book, text(input, 'claimId'))
  const history = linkHistory(book, claimId)
  const latest = history.at(-1)
  return {
    claimId, status: latest?.status ?? 'unlinked',
    current: latest?.status === 'linked' ? latest : null, history,
  }
}

function transition(book: Book, previous: Data, event: Data): Data {
  // Seed the journal once for existing links. Both writes share one book revision.
  if (!rows(book, crmHistory).some(row => row.claimId === previous.claimId)) {
    append(book, crmHistory, previous)
  }
  append(book, crmHistory, event)
  const links = rows(book, crm)
  links[links.indexOf(previous)] = event
  return { ...event }
}

function linkCrm(book: Book, input: Data, ctx: Context): Data {
  requireCompany(ctx)
  const action = Object.hasOwn(input, 'action') ? choice(input, 'action', ['withdraw', 'correct']) : undefined
  const changes = ['claimId', 'action', 'expectedRef', 'reason']
  const allowed = action ? changes : ['claimId']
  fields(input, action === 'withdraw' ? allowed : [...allowed, ...crmFields])
  const claim = claimById(book, text(input, 'claimId'))
  const previous = rows(book, crm).find(row => row.claimId === claim.id)
  const audit = { recordedBy: ctx.actor, recordedAt: ctx.now }
  if (action === 'withdraw') {
    const withdrawnRef = text(input, 'expectedRef')
    if (previous?.status !== 'linked' || previous.externalRef !== withdrawnRef) {
      throw new Error('Identify the current linked CRM reference to withdraw')
    }
    return transition(book, previous, {
      claimId: claim.id, status: 'withdrawn', withdrawnRef, reason: text(input, 'reason'), ...audit,
    })
  }
  if (!action && !crmFields.some(key => Object.hasOwn(input, key))) {
    if (previous) return { ...previous }
    qualification(book, claim.id)
    const recorded = rows(book, submissions).find(row => row.id === claim.id)
    const material: Data = {
      status: 'prepared', claimId: claim.id, deliveryKey: claim.id, partnerId: claim.partnerId,
      customer: claim.customer, offering: claim.offering, kind: claim.kind,
      occurredAt: claim.occurredAt, termsId: claim.termsId,
      contactConsent: recorded?.contactConsent ?? 'account_only',
    }
    if (recorded?.work !== undefined) material.work = recorded.work
    if (recorded?.contactConsent === 'share' || recorded?.contactConsent === 'outreach') {
      material.contactEmail = text(recorded, 'contactEmail')
      if (recorded.contactName !== undefined) material.contactName = text(recorded, 'contactName')
    }
    return material
  }
  const externalRef = text(input, 'externalRef')
  const readBackRef = text(input, 'readBackRef')
  const deliveryEvidence = text(input, 'deliveryEvidence')
  const readBackEvidence = text(input, 'readBackEvidence')
  const readBackAt = observedAt(input, 'readBackAt', ctx.now)
  if (externalRef !== readBackRef || deliveryEvidence.trim() === readBackEvidence.trim()) {
    throw new Error('Matching CRM references and independent read-back evidence required')
  }
  const record = { claimId: claim.id, externalRef, readBackRef, deliveryEvidence, readBackEvidence, readBackAt }
  if (!action && previous) {
    if (previous.status === 'withdrawn') throw new Error('Withdrawn CRM link requires explicit correction')
    if (!sameFields(previous, record)) throw new Error('Claim already has a verified CRM link')
    return { ...previous }
  }
  if (Date.parse(readBackAt) < Date.parse(text(qualification(book, claim.id), 'occurredAt'))) {
    throw new Error('CRM read-back predates qualification')
  }
  const row = { ...record, status: 'linked', ...audit }
  if (action === 'correct') {
    const expectedRef = text(input, 'expectedRef')
    const reason = text(input, 'reason')
    if (previous?.status !== 'withdrawn' || previous.withdrawnRef !== expectedRef ||
        externalRef.trim() === expectedRef.trim()) {
      throw new Error('Identify the withdrawn reference and a different verified replacement')
    }
    const used = new Set(linkHistory(book, claim.id).filter(row => row.status === 'linked')
      .flatMap(row => [text(row, 'deliveryEvidence').trim(), text(row, 'readBackEvidence').trim()]))
    if (Date.parse(readBackAt) <= Date.parse(text(previous, 'recordedAt')) ||
        used.has(deliveryEvidence.trim()) || used.has(readBackEvidence.trim())) {
      throw new Error('Fresh delivery evidence and an independent read-back after withdrawal required')
    }
    return transition(book, previous, { ...row, replaces: expectedRef, reason })
  }
  append(book, crm, row)
  return { ...row }
}

export const commands: Commands = {
  'claim.draft': (book, input, ctx) => submit(book, input, ctx, true),
  'claim.record': (book, input, ctx) => Object.hasOwn(input, 'claimId')
    ? milestone(book, input, ctx)
    : submit(book, input, ctx, false),
  'claim.read_crm': readCrm,
  'claim.link_crm': linkCrm,
}
