/**
 * PARTNER-013. Inputs are flat. For an action already sourced by the host:
 *   handoff.prepare        { caseId: 'intro-8' }
 *   handoff.assign         { caseId: 'intro-8', revision: 'r1', attemptId: 'try-8' }
 *   handoff.record_outcome { caseId: 'intro-8', evidenceId: 'mail-readback-8' }
 *
 * The host writes trusted, normalized records to Book.extra. Do not populate
 * these namespaces from tool input, partner notes, or unverified provider text.
 *
 * actions.plans: One current record per logical effect, with id (the case ID),
 * revision, partnerId, kind (introduction, settlement_exception, materials,
 * promotion, follow_up), named audience[], purpose, dueAt, validUntil,
 * disposition (allowed, banned, blocked), and authorityEvidence. Include channel
 * for allowed work, otherwise reason. proof is delivery, finance_resolution, or
 * resolution. Include claimId for introductions, batchId for settlement
 * exceptions, and scoped factIds[] and materialIds[]. An allowed plan may name
 * reservedAct (attestation, assent, first_person_statement, provider_reserved),
 * reservedActor, reservedChannel, reservedStep, reservedReason and
 * reservedEvidence. Normalize actual contact permission, promotion policy and
 * the precise reservation from authoritative sources. The agent still owns
 * the case. Keep the case ID and subject stable and advance revision on changes
 * to policy, contact, route,
 * terms, material version, or the required contribution.
 *
 * actions.materials: id, termsId, optional partnerId, url, evidence, facts[],
 * validUntil and optional retired. Use immutable IDs for published versions.
 *
 * actions.evidence: immutable id, caseId, revision, kind, observedAt, reference,
 * and attemptId for transport observations. submitted, unknown and failed all
 * require reconciliation. verified requires the plan's proof type and actual
 * readback of the required effect. absent requires terminal verification that
 * the original attempt produced no effect and cannot still do so. A new attempt
 * then also needs a fresh contact_checked observation against the original
 * attemptId and current revision, with contact (clear or blocked) and validUntil.
 * Check contact after a missed date even if nothing has been sent (omit attemptId).
 * contributed, acknowledged and note require actor, the evidenced actual author.
 * A contribution omits attemptId and must match the recorded request. To
 * assign that request, omit attemptId. An external act reserved to a person
 * instead uses an attemptId so its outcome can be reconciled before any repeat.
 *
 * Persist a fresh reservation atomically before using its dispatch instruction.
 * The agent uses the authorized channel outside this module, with attemptId
 * as the transport idempotency key where supported. If dispatch is interrupted
 * or its result is ambiguous, verify the existing attempt. A replay never
 * grants a second dispatch. Use one scoped contribution task per case, updating
 * it for a new revision and reconciling any ambiguous notifications before
 * repeating them. Enforce sessions, standing authority, Pause and storage
 * revision checks in the host, including before external transport.
 */
import { isCompany } from '../access.ts'
import type { Book, Commands, Context, Data } from '../model.ts'
import {
  isPartnerContact, matching, materialsFor, readEvidence, readPlan, subjectFor,
} from './sources.ts'
import type { Observation, Plan, Reservation } from './sources.ts'
import { inputFields, optionalText, sameRecord, text, utc } from './validation.ts'

type AttemptState = 'reserved' | 'submitted' | 'unknown' | 'failed' | 'absent' | 'verified'
type Attempt = {
  id: string
  revision: string
  actor: string
  reservedBy: string
  startedAt: string
  updatedAt: string
  state: AttemptState
}

type Preparation = { plan: Plan; actor: string; at: string }
type ContributionRequest = { revision: string; reservation: Reservation; actor: string; at: string }
type RecordedObservation = { evidence: Observation; recordedBy: string; recordedAt: string }

export type ActionCase = {
  id: string
  agent: string
  preparations: Preparation[]
  requests: ContributionRequest[]
  attempts: Attempt[]
  observations: RecordedObservation[]
}

function requireOperator(ctx: Context): void {
  if (!isCompany(ctx)) throw new Error('Owner action or company delegation required')
}

export function cases(book: Book): ActionCase[] {
  // This namespace is written only by these commands.
  return (book.extra.actions ?? []) as ActionCase[]
}

export function prepared(action: ActionCase): Preparation {
  return action.preparations[action.preparations.length - 1]!
}

export function lastAttempt(action: ActionCase): Attempt | undefined {
  return action.attempts[action.attempts.length - 1]
}

/** What is recorded of one attempt of a case, if it was ever handed out. */
export function attemptState(book: Book, caseId: unknown, attemptId: unknown): AttemptState | undefined {
  return cases(book).find(action => action.id === caseId)?.attempts.find(attempt => attempt.id === attemptId)?.state
}

function sameSubject(previous: Plan, current: Plan): boolean {
  return previous.kind === current.kind && previous.partnerId === current.partnerId &&
    previous.claimId === current.claimId && previous.batchId === current.batchId
}

function currentPacket(book: Book, plan: Plan, now: string) {
  const subject = subjectFor(book, plan, now)
  const materials = plan.disposition === 'allowed' ? materialsFor(book, plan, subject.terms, now) : []
  return { ...subject, materials }
}

type Packet = ReturnType<typeof currentPacket>

function requestFor(action: ActionCase, revision: string): ContributionRequest | undefined {
  return action.requests.find(request => request.revision === revision)
}

function latestCheck(action: ActionCase, revision: string, attemptId: string | null) {
  return action.observations.map(record => record.evidence).filter(evidence =>
    evidence.kind === 'contact_checked' && evidence.revision === revision && evidence.attemptId === attemptId,
  ).at(-1)
}

function contributed(action: ActionCase, revision: string): boolean {
  return action.observations.some(({ evidence }) => evidence.kind === 'contributed' && evidence.revision === revision)
}

export function preparedState(book: Book, action: ActionCase, now: string) {
  const { plan } = prepared(action)
  const { state } = availability(action, plan, currentPacket(book, plan, now), now)
  // A missed deadline can require a check while a contribution is still outstanding.
  const waiting = !!requestFor(action, plan.revision) && !contributed(action, plan.revision)
  return { state, waiting }
}

function availability(action: ActionCase, plan: Plan, packet: Packet, now: string) {
  const attempt = lastAttempt(action)
  if (attempt?.state === 'verified') return { state: 'completed', reason: null }
  if (attempt && attempt.state !== 'absent') {
    const state = attempt.state === 'reserved' &&
        preparedFor(action, attempt.revision).plan.reserved?.act === 'provider_reserved'
      ? 'waiting_for_reserved_act'
      : attempt.state
    return { state, reason: 'Verify the original attempt before any repeat' }
  }
  if (plan.disposition === 'banned') return { state: 'skipped', reason: plan.reason }
  if (plan.disposition === 'blocked') return { state: 'blocked', reason: plan.reason }
  if (plan.validUntil <= now) return { state: 'blocked', reason: 'Refresh action authority' }
  if (!packet.partner.active && plan.kind !== 'settlement_exception') {
    return { state: 'blocked', reason: 'Partner membership has ended' }
  }
  if (packet.materials.some(material => !material.current) ||
      ((plan.kind === 'materials' || plan.kind === 'promotion') && !packet.materials.length)) {
    return { state: 'blocked', reason: 'Retrieve the current partner materials' }
  }

  const check = latestCheck(action, plan.revision, attempt?.id ?? null)
  const checkedAfter = [attempt?.updatedAt, now >= plan.dueAt ? plan.dueAt : undefined]
    .filter((date): date is string => date !== undefined).sort().at(-1)
  if (check?.contact === 'blocked') {
    return { state: 'needs_contact_check', reason: 'Resolve the current contact restriction' }
  }
  if ((checkedAfter && (!check || check.observedAt < checkedAfter)) ||
      (check && (!check.validUntil || check.validUntil <= now))) {
    return { state: 'needs_contact_check', reason: 'Verify current contact before proceeding' }
  }
  if (plan.reserved && plan.reserved.act !== 'provider_reserved' && !contributed(action, plan.revision)) {
    const waiting = !!requestFor(action, plan.revision)
    return { state: waiting ? 'waiting_for_contribution' : 'needs_contribution', reason: plan.reserved.reason }
  }
  return { state: 'prepared', reason: null }
}

function preparedFor(action: ActionCase, revision: string): Preparation {
  const preparation = action.preparations.find(row => row.plan.revision === revision)
  if (!preparation) throw new Error('Action revision was not prepared')
  return preparation
}

function prepare(book: Book, input: Data, ctx: Context) {
  requireOperator(ctx)
  const id = text(inputFields(input, ['caseId']), 'caseId')
  const now = utc({ now: ctx.now }, 'now')
  const plan = readPlan(book, id)
  const packet = currentPacket(book, plan, now)
  let action = matching(cases(book), id)
  if (!action) {
    action = { id, agent: ctx.actor, preparations: [], requests: [], attempts: [], observations: [] }
    action.preparations.push({ plan, actor: ctx.actor, at: now })
    const storedCases = book.extra.actions ??= []
    storedCases.push(action)
  } else {
    const previous = prepared(action)
    if (!sameSubject(previous.plan, plan)) throw new Error('Action subject changed')
    if (previous.plan.revision !== plan.revision) {
      if (action.preparations.some(row => row.plan.revision === plan.revision)) {
        throw new Error('Action revision was reused')
      }
      action.preparations.push({ plan, actor: ctx.actor, at: now })
    } else if (!sameRecord(previous.plan, plan)) {
      throw new Error('Action plan changed without a new revision')
    }
  }
  return structuredClone({
    ...action, ...availability(action, plan, packet, now), plan, ...packet, overdue: now >= plan.dueAt,
  })
}

function assign(book: Book, input: Data, ctx: Context) {
  requireOperator(ctx)
  const data = inputFields(input, ['caseId', 'revision', 'attemptId'])
  const id = text(data, 'caseId')
  const revision = text(data, 'revision')
  const attemptId = optionalText(data, 'attemptId')
  const now = utc({ now: ctx.now }, 'now')
  const action = matching(cases(book), id)
  if (!action || action.agent !== ctx.actor) throw new Error('Action is unavailable to this agent')
  const plan = readPlan(book, id)
  if (plan.revision !== revision || !sameRecord(prepared(action).plan, plan)) {
    throw new Error('Action plan changed. Prepare the current revision')
  }
  const packet = currentPacket(book, plan, now)
  const status = availability(action, plan, packet, now)
  const reply = { caseId: id, ...status, dispatch: null }
  if (status.state === 'needs_contribution' && !attemptId && plan.reserved) {
    const { act, actor, channel, step, reason, evidence } = plan.reserved
    action.requests.push({ revision, reservation: plan.reserved, actor: ctx.actor, at: now })
    const sources = [packet.partner.evidence, packet.claim?.evidence, ...packet.facts.map(fact => fact.evidence),
      ...packet.materials.map(material => material.evidence)].filter((ref): ref is string => !!ref)
    return { ...reply, state: 'waiting_for_contribution',
      request: { revision, act, actor, channel, step, reason, evidence, sources } }
  }
  if (status.state !== 'prepared' || !attemptId) return reply

  for (const other of cases(book)) {
    if (!matching(other.attempts, attemptId)) continue
    if (other.id !== action.id) throw new Error('Attempt ID already belongs to another action')
    return reply
  }
  const reservation = plan.reserved?.act === 'provider_reserved' ? plan.reserved : null
  const attempt: Attempt = {
    id: attemptId, revision, actor: reservation?.actor ?? ctx.actor, reservedBy: ctx.actor,
    startedAt: now, updatedAt: now, state: 'reserved',
  }
  action.attempts.push(attempt)
  return structuredClone({
    caseId: id, state: reservation ? 'waiting_for_reserved_act' : 'reserved',
    dispatch: {
      kind: reservation ? 'reserved_act' : 'agent', attemptId, revision, actor: attempt.actor,
      channel: reservation?.channel ?? plan.channel, audience: plan.audience,
      authorityEvidence: plan.authorityEvidence, reservation,
    },
  })
}

function checkObservation(action: ActionCase, evidence: Observation) {
  const preparation = preparedFor(action, evidence.revision)
  const { plan } = preparation
  const attempt = lastAttempt(action)
  const referencedAttempt = evidence.attemptId ? matching(action.attempts, evidence.attemptId) : undefined
  if (evidence.observedAt < preparation.at ||
      (evidence.attemptId && (!referencedAttempt || evidence.observedAt < referencedAttempt.startedAt))) {
    throw new Error('Evidence does not cover this action occurrence')
  }

  switch (evidence.kind) {
    case 'contact_checked': {
      const prior = latestCheck(action, evidence.revision, evidence.attemptId)
      if (prepared(action).plan.revision !== evidence.revision || evidence.attemptId !== (attempt?.id ?? null) ||
          (attempt && (attempt.state !== 'absent' || evidence.observedAt < attempt.updatedAt)) ||
          !evidence.validUntil || evidence.validUntil <= evidence.observedAt ||
          (prior && (evidence.observedAt < prior.observedAt ||
            (evidence.observedAt === prior.observedAt && prior.contact === 'blocked')))) {
        throw new Error('Contact check does not cover the current action')
      }
      return
    }
    case 'contributed': {
      const request = requestFor(action, evidence.revision)
      if (!request || evidence.attemptId || evidence.actor !== request.reservation.actor ||
          evidence.observedAt < request.at || contributed(action, evidence.revision)) {
        throw new Error('Evidence does not match the reserved contribution')
      }
      return
    }
    case 'acknowledged':
    case 'note':
      if (!evidence.actor || (evidence.kind === 'acknowledged' && !referencedAttempt) ||
          (referencedAttempt && evidence.revision !== referencedAttempt.revision)) {
        throw new Error('Evidence does not identify the actual author and action')
      }
      return
    default:
      if (!attempt || attempt.id !== evidence.attemptId || attempt.revision !== evidence.revision ||
          attempt.state === 'verified' || attempt.state === 'absent' || evidence.observedAt < attempt.updatedAt ||
          (evidence.kind === 'verified' && evidence.proof !== plan.proof) ||
          (evidence.actor && evidence.actor !== attempt.actor) ||
          (plan.reserved?.act === 'provider_reserved' &&
            (evidence.kind === 'submitted' || evidence.kind === 'verified') && evidence.actor !== attempt.actor)) {
        throw new Error('Evidence does not verify the original attempt')
      }
      return { attempt, state: evidence.kind }
  }
}

function record(book: Book, data: Data, ctx: Context) {
  const id = text(data, 'caseId')
  const now = utc({ now: ctx.now }, 'now')
  const evidence = readEvidence(book, text(data, 'evidenceId'), now)
  const action = matching(cases(book), id)
  if (!action || evidence.caseId !== id) throw new Error('Evidence is outside the action case')

  const { plan } = preparedFor(action, evidence.revision)
  const partnerScoped = !isCompany(ctx)
  if (partnerScoped) {
    if ((evidence.kind !== 'contributed' && evidence.kind !== 'acknowledged' && evidence.kind !== 'note') ||
        !evidence.actor || !isPartnerContact(book, plan.partnerId, plan.kind, evidence.actor, now, ctx)) {
      throw new Error('Partner authority does not cover the evidence')
    }
    const current = readPlan(book, id)
    if (current.revision !== evidence.revision || current.disposition !== 'allowed' ||
        current.validUntil <= now || !sameRecord(plan, current)) {
      throw new Error('Action contribution is stale')
    }
  }
  if (evidence.kind === 'acknowledged' &&
      (!evidence.actor || !isPartnerContact(book, plan.partnerId, plan.kind, evidence.actor, now))) {
    throw new Error('Acknowledgement must come from the scoped partner')
  }

  const prior = action.observations.find(row => row.evidence.id === evidence.id)
  if (prior) {
    if (!sameRecord(prior.evidence, evidence)) throw new Error('Action evidence changed')
  } else {
    const transition = checkObservation(action, evidence)
    action.observations.push({ evidence, recordedBy: ctx.actor, recordedAt: now })
    if (transition) {
      transition.attempt.state = transition.state
      transition.attempt.updatedAt = evidence.observedAt
    }
  }

  return partnerScoped ? { caseId: id, evidenceId: evidence.id, recorded: true } : {
    caseId: id, evidenceId: evidence.id, recorded: true, outcome: evidence.kind, attemptState: lastAttempt(action)?.state ?? null,
  }
}

function recordOutcome(book: Book, input: Data, ctx: Context) {
  if (isCompany(ctx)) return record(book, inputFields(input, ['caseId', 'evidenceId']), ctx)
  try {
    return record(book, inputFields(input, ['caseId', 'evidenceId']), ctx)
  } catch {
    throw new Error('Action contribution is unavailable')
  }
}

export const commands: Commands = {
  'handoff.prepare': prepare,
  'handoff.assign': assign,
  'handoff.record_outcome': recordOutcome,
}
