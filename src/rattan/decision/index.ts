/**
 * Resolve or explain a sale with { saleId: 'sale-42' }. The company can correct
 * precedence with { saleId: 'sale-42', claimId: 'claim-7', evidenceId: 'claim-7' }
 * using the eligible claim's recorded evidence. A verified decision.correction_evidence
 * row { id, saleId, claimId, evidence } also supports an award or a withheld
 * entitlement (claimId null). Correct the first collected sale for the
 * customer, offering and mode, then resolve affected later sales again.
 *
 * The company's claim.record with status 'declined' and an exclusion writes the
 * decision.eligibility rows { id, kind, customer, offering, occurredAt, evidence }.
 * An existing_opportunity excludes a claim at or after its occurrence. A
 * withdrawn row stops the exclusion named in withdraws. A self_referral row also requires partnerId and
 * applies if it occurred by the first collected sale. Use stable source
 * identities and the event time. Claim ingestion verifies assigned terms
 * and evidence, including acceptance of historical terms at claim time.
 *
 * A scoped partner disputes an outcome with { saleId, claimId, evidence }.
 * This evidence is a partner submission. Company explanations include the
 * decision journal in extra.decision and disputes in extra['decision.disputes'].
 * The host saves changes atomically and calls commission.reconcile.
 */
import { isCompany, requireCompany, withinLimit } from '../access.ts'
import { OwnEntry, type Book, type Commands, type Context, type Data, type Decision, type Fact } from '../model.ts'
import { disputedSale } from './disputes.ts'
import { nearClaims, nearNext } from './near.ts'
import { candidateOutcome, evaluatePolicy, findSale, hasEvidence } from './policy.ts'

interface Correction {
  claimId: string | null
  evidenceId: string
  evidence: string
}

function sameDecision(decision: Decision, other: Decision | Data | undefined): boolean {
  return other !== undefined && other.saleId === decision.saleId && other.claimId === decision.claimId
    && other.reason === decision.reason && Array.isArray(other.considered)
    && other.considered.length === decision.considered.length
    && other.considered.every((id, index) => id === decision.considered[index])
}

function latestResolution(book: Book, saleId: string): Data | undefined {
  return (book.extra.decision ?? []).filter(row => row.saleId === saleId).at(-1)
}

function verifiedCorrection(
  book: Book,
  policy: ReturnType<typeof evaluatePolicy>,
  claimId: string | null,
  evidenceId: string,
): Correction | undefined {
  const candidate = policy.candidates.find(({ claim }) => claim.id === claimId)
  if (claimId !== null && candidate?.check.status !== 'eligible') return undefined

  const verified = (book.extra['decision.correction_evidence'] ?? []).find(row =>
    row.id === evidenceId && row.saleId === policy.firstSale.id && row.claimId === claimId)
  if (verified && hasEvidence(verified.evidence)) return { claimId, evidenceId, evidence: verified.evidence }
  if (candidate?.claim.id === evidenceId) return { claimId, evidenceId, evidence: candidate.claim.evidence }
  return undefined
}

function correctionProblem(policy: ReturnType<typeof evaluatePolicy>, claimId: string | null): string {
  const refused = 'The correction lacks verified evidence for this claim and sale.'
  if (claimId === null) return `${refused} To withhold credit, evidenceId names a recorded correction for this sale`
  const check = policy.candidates.find(({ claim }) => claim.id === claimId)?.check
  if (!check) return `${refused} claimId names no claim for this customer and offering. claim.explain lists them in candidates`
  if (check.status !== 'eligible') return `${refused} This claim cannot earn the sale: ${check.reason}`
  return `${refused} To rely on the claim’s own evidence, set evidenceId to the same ID as claimId`
}

function corrected(decision: Decision, correction: Correction): Decision {
  return {
    ...decision,
    claimId: correction.claimId,
    reason: correction.claimId === null
      ? 'An evidenced correction withheld attribution.'
      : 'An evidenced correction selected an eligible claim.',
  }
}

export function evaluate(book: Book, sale: Fact) {
  const policy = evaluatePolicy(book, sale)
  const anchor = policy.firstSale.id
  const current = book.decisions.find(row => row.saleId === anchor)
  const recorded = latestResolution(book, anchor)
  const correction = current && recorded?.correctionSaleId === anchor
    && sameDecision(current, recorded) && typeof recorded.evidenceId === 'string'
    ? verifiedCorrection(book, policy, current.claimId, recorded.evidenceId)
    : undefined
  const decision = correction ? corrected(policy.decision, correction) : policy.decision
  return { ...policy, decision, correction }
}

export function decide(book: Book, saleId: string): Decision {
  const sale = findSale(book, saleId)
  if (sale) return evaluate(book, sale).decision
  return { saleId, claimId: null, considered: [], reason: 'No canonical sale fact exists.' }
}

function checkInput(input: Data, allowed: string[]): void {
  if (input === null || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some(key => !allowed.includes(key))) throw new Error('Invalid command fields.')
}

function readId(input: Data, key: string): string {
  const value = input[key]
  if (!Object.hasOwn(input, key) || typeof value !== 'string' || value.length === 0) {
    throw new Error(`A nonempty ${key} is required.`)
  }
  return value
}

function attribution(ctx: Context) {
  if (!hasEvidence(ctx.actor) || !Number.isFinite(Date.parse(ctx.now))) {
    throw new Error('An authenticated actor and timestamp are required.')
  }
  return { actor: ctx.actor, occurredAt: ctx.now }
}

function requireSale(book: Book, saleId: string): Fact {
  const sale = findSale(book, saleId)
  if (!sale) throw new Error('Sale not found.')
  return sale
}

function partnerOutcome(book: Book, saleId: string, ctx: Context) {
  const partner = book.partners.find(row => row.id === ctx.partnerId)
  const current = book.decisions.find(row => row.saleId === saleId)
  const sale = findSale(book, saleId)
  if ((ctx.role !== 'sales' && ctx.role !== 'finance') || !partner || !current || !sale
    || !hasEvidence(ctx.actor)
    || !partner.contacts.some(contact => contact.role === ctx.role
      && contact.email.toLowerCase() === ctx.actor.toLowerCase())) throw new Error('Claim outcome not found.')

  const claims = book.claims.filter(claim => claim.partnerId === partner.id
    && claim.customer === sale.customer && claim.offering === sale.offering
    && (current.considered.includes(claim.id) || current.claimId === claim.id))
  if (!claims.length) throw new Error('Claim outcome not found.')
  return { sale, current, claims, partnerId: partner.id }
}

function explain(book: Book, input: Data, ctx: Context) {
  checkInput(input, ['saleId'])
  const saleId = readId(input, 'saleId')
  const disputes = (book.extra['decision.disputes'] ?? []).filter(row => row.saleId === saleId)
  if (isCompany(ctx)) {
    const sale = requireSale(book, saleId)
    const { firstSale, decision, candidates, flags, correction } = evaluate(book, sale)
    return structuredClone({
      sale, firstSale, current: book.decisions.find(row => row.saleId === saleId) ?? null,
      evaluated: decision, flags, correction: correction ?? null,
      candidates: candidates.map(candidate => {
        const { outcome, reason } = candidateOutcome(candidate, decision, candidates, !!correction)
        return { ...candidate, outcome, reason }
      }),
      history: (book.extra.decision ?? []).filter(row => row.saleId === saleId),
      disputes,
    })
  }

  const { sale, current, claims } = partnerOutcome(book, saleId, ctx)
  const evaluation = evaluate(book, sale)
  const matches = sameDecision(current, evaluation.decision)
  return {
    saleId,
    claims: claims.map(claim => {
      const candidate = matches
        ? evaluation.candidates.find(row => row.claim.id === claim.id)
        : undefined
      const outcome = current.claimId === claim.id ? 'credited' : 'not_credited'
      const reason = candidate
        ? candidateOutcome(candidate, evaluation.decision, evaluation.candidates, !!evaluation.correction).partnerReason
        : null
      return {
        claimId: claim.id,
        outcome,
        reason: reason ?? (outcome === 'credited' ? 'The recorded decision credited this claim.'
          : 'The recorded attribution policy did not award credit to this claim.'),
      }
    }),
    disputes: disputes.filter(row => row.partnerId === ctx.partnerId && row.actor === ctx.actor
      && typeof row.occurredAt === 'string' && hasEvidence(row.evidence)
      && claims.some(claim => claim.id === row.claimId))
      .map(({ claimId, partnerId, evidence, actor, occurredAt }) =>
        ({ saleId, claimId, partnerId, evidence, actor, occurredAt })),
  }
}

function resolve(book: Book, input: Data, ctx: Context): Decision {
  requireCompany(ctx)
  checkInput(input, ['saleId', 'claimId', 'evidenceId'])
  const saleId = readId(input, 'saleId')
  const sale = requireSale(book, saleId)
  const policy = evaluate(book, sale)
  let { decision, correction } = policy
  if (Object.hasOwn(input, 'claimId') || Object.hasOwn(input, 'evidenceId')) {
    if (policy.firstSale.id !== sale.id) throw new Error('Correct the first collected sale.')
    const claimId = Object.hasOwn(input, 'claimId') && input.claimId === null ? null : readId(input, 'claimId')
    correction = verifiedCorrection(book, policy, claimId, readId(input, 'evidenceId'))
    if (!correction) throw new Error(correctionProblem(policy, claimId))
    decision = corrected(decision, correction)
  }

  const index = book.decisions.findIndex(row => row.saleId === saleId)
  const previous = book.decisions[index]
  const latest = latestResolution(book, saleId)
  const correctionSaleId = correction ? policy.firstSale.id : undefined
  if (sameDecision(decision, previous) && latest?.correctionSaleId === correctionSaleId
    && latest?.evidenceId === correction?.evidenceId && latest?.evidence === correction?.evidence) return decision

  const recorded = {
    ...decision, considered: [...decision.considered], ...attribution(ctx),
    ...(correction && { correctionSaleId, evidenceId: correction.evidenceId, evidence: correction.evidence }),
  }
  const journal = book.extra.decision ??= []
  if (previous && !sameDecision(previous, latest)) {
    journal.push({ ...previous, considered: [...previous.considered] })
  }
  journal.push(recorded)

  const current = { ...decision, considered: [...decision.considered] }
  if (index === -1) book.decisions.push(current)
  else book.decisions[index] = current
  return decision
}

function resolved(book: Book, input: Data, ctx: Context) {
  const decision = resolve(book, input, ctx)
  const near = decision.considered.length ? [] : nearClaims(book, requireSale(book, decision.saleId))
  return near.length ? { ...decision, nearClaims: near, next: nearNext } : decision
}

const openDisputes = 20

function recordDispute(book: Book, input: Data, ctx: Context): Data {
  checkInput(input, ['saleId', 'claimId', 'evidence'])
  const saleId = readId(input, 'saleId')
  const claimId = readId(input, 'claimId')
  const { claims, partnerId } = partnerOutcome(book, saleId, ctx)
  if (!claims.some(claim => claim.id === claimId)) throw new Error('Claim outcome not found.')
  const evidence = input.evidence
  if (!Object.hasOwn(input, 'evidence') || !hasEvidence(evidence)) throw new Error('Dispute evidence is required.')
  withinLimit(input, ctx)

  const record = { saleId, claimId, partnerId, evidence, ...attribution(ctx) }
  const disputes = book.extra['decision.disputes'] ??= []
  const previous = disputes.find(row => row.saleId === saleId && row.claimId === claimId
    && row.partnerId === record.partnerId && row.actor === record.actor && row.evidence === evidence)
  if (previous && typeof previous.occurredAt === 'string') {
    return { ...record, occurredAt: previous.occurredAt }
  }
  const decidedAt = String(latestResolution(book, saleId)?.occurredAt ?? '')
  if (disputes.filter(row => row.saleId === saleId && row.partnerId === partnerId && row.actor === record.actor
    && String(row.occurredAt) >= decidedAt).length >= openDisputes) {
    throw new OwnEntry(`You entered ${openDisputes} disputes about this sale since it was decided. Write to the company about anything further.`)
  }
  disputes.push(record)
  return { ...record }
}

export const commands: Commands = {
  'claim.explain': (book, input, ctx) => {
    if (!Object.hasOwn(input, 'disputeRef')) return explain(book, input, ctx)
    checkInput(input, ['disputeRef'])
    return disputedSale(book, readId(input, 'disputeRef'), ctx).then(saleId => explain(book, { saleId }, ctx))
  },
  'claim.resolve': resolved,
  'claim.record_dispute': recordDispute,
}
