import { uncountedReturns } from '../billing/index.ts'
import type { Book, Data, Decision, Line } from '../model.ts'
import { assess, compare } from './calculation.ts'
import type { Assessment, Effect } from './calculation.ts'

type LineKey = Pick<Line, 'saleId' | 'factId' | 'partnerId' | 'claimId' | 'termsId' | 'mode'>

interface Actual {
  line: Line
  basis: bigint
  cents: bigint
}

const descriptions = {
  sale: 'Collected revenue',
  refund: 'Succeeded refund',
  dispute: 'Dispute opened',
  won: 'Dispute won',
  lost: 'Dispute lost',
}

function key(line: LineKey): string {
  return JSON.stringify([line.saleId, line.factId, line.partnerId, line.claimId, line.termsId, line.mode])
}

function copyDecision(decision: Decision | undefined): Decision | null {
  return decision ? { ...decision, considered: [...decision.considered] } : null
}

function safeCents(value: bigint): number {
  const cents = Number(value)
  if (!Number.isSafeInteger(cents)) throw new Error('Commission delta exceeds the safe integer range')
  return cents
}

export function plan(book: Book) {
  const { facts, sales, issues } = assess(book)
  const actual = new Map<string, Actual>()
  const accrualIds = new Map<string, string>()
  const usedIds = new Set<string>()
  const blocked = new Set<string>()
  const lines: Line[] = []
  const audit: Data[] = []
  let serial = book.lines.length

  for (const line of book.lines) {
    if (usedIds.has(line.id)) throw new Error('Commission line IDs must be unique')
    usedIds.add(line.id)
    const sale = sales.get(line.saleId)?.sale
    const fact = facts.get(line.factId)
    if (!sale || !fact || fact.saleId !== sale.id || fact.mode !== line.mode || fact.mode !== sale.mode
      || fact.customer !== sale.customer || fact.offering !== sale.offering
      || !Number.isFinite(Date.parse(line.maturesAt))
      || !Number.isSafeInteger(line.basis) || !Number.isSafeInteger(line.cents)) {
      blocked.add(line.saleId)
      issues.push({ saleId: line.saleId, factId: line.factId, reason: 'Existing line has no matching source or valid amount' })
      continue
    }
    const id = key(line)
    if (line.factId === line.saleId && line.basis > 0 && !accrualIds.has(id)) accrualIds.set(id, line.id)
    const previous = actual.get(id)
    actual.set(id, {
      line,
      basis: (previous?.basis ?? 0n) + BigInt(line.basis),
      cents: (previous?.cents ?? 0n) + BigInt(line.cents),
    })
  }

  function append(
    identity: LineKey,
    assessment: Assessment,
    previous: Actual | undefined,
    effect?: Effect,
  ): void {
    const before = effect?.before ?? { basis: 0, cents: 0 }
    const after = effect?.after ?? { basis: 0, cents: 0 }
    const priorBasis = previous?.basis ?? 0n
    const priorCents = previous?.cents ?? 0n
    const basis = safeCents(BigInt(after.basis - before.basis) - priorBasis)
    const cents = safeCents(BigInt(after.cents - before.cents) - priorCents)
    if (basis === 0 && cents === 0) return

    const fact = facts.get(identity.factId)
    if (!fact) throw new Error('Commission line requires a source fact')
    let id: string
    do id = 'commission:' + ++serial
    while (usedIds.has(id))
    usedIds.add(id)

    let reason: string
    let maturesAt: string
    if (effect && assessment.holdUntil !== undefined) {
      reason = previous ? 'Recomputed ' + descriptions[fact.kind].toLowerCase() : descriptions[fact.kind]
      maturesAt = new Date(Math.max(assessment.holdUntil, Date.parse(fact.occurredAt))).toISOString()
    } else {
      if (!previous) throw new Error('Commission reversal requires an existing line')
      reason = assessment.effects?.length ? 'Reversal after entitlement or source changed' : assessment.reason
      maturesAt = previous.line.maturesAt
    }

    lines.push({ ...identity, id, basis, cents, occurredAt: fact.occurredAt, maturesAt, reason })
    const accrualKey = key({ ...identity, factId: identity.saleId })
    if (identity.factId === identity.saleId && basis > 0 && !accrualIds.has(accrualKey)) {
      accrualIds.set(accrualKey, id)
    }
    audit.push({
      lineId: id,
      firstSaleId: assessment.firstSale.id,
      decision: copyDecision(assessment.decision),
      renewalDecision: copyDecision(assessment.renewalDecision),
      accrualLineId: accrualIds.get(accrualKey) ?? null,
      previousLineId: previous?.line.id ?? null,
      priorBasis: safeCents(priorBasis),
      priorCents: safeCents(priorCents),
      before,
      after,
    })
  }

  const desired = new Map<string, { identity: LineKey; assessment: Assessment; effect: Effect }>()
  for (const assessment of sales.values()) {
    const { sale, claim, terms, effects } = assessment
    if (!claim || !terms || !effects || blocked.has(sale.id)) continue
    for (const effect of effects) {
      const identity = {
        saleId: sale.id, factId: effect.fact.id, partnerId: claim.partnerId,
        claimId: claim.id, termsId: terms.id, mode: sale.mode,
      }
      desired.set(key(identity), { identity, assessment, effect })
    }
  }

  for (const [id, previous] of [...actual].sort(([left], [right]) => compare(left, right))) {
    if (desired.has(id)) continue
    const { saleId, factId, partnerId, claimId, termsId, mode } = previous.line
    const assessment = sales.get(saleId)
    if (!assessment || !assessment.effects || blocked.has(saleId)) continue
    append({ saleId, factId, partnerId, claimId, termsId, mode }, assessment, previous)
  }

  for (const [id, entry] of desired) {
    append(entry.identity, entry.assessment, actual.get(id), entry.effect)
  }

  // Money that went back lowers commission once its amount is known. Until then the sale is not settled.
  for (const issue of uncountedReturns(book)) {
    if (sales.get(issue.saleId)?.effects?.at(-1)?.after.basis) issues.push(issue)
  }

  issues.sort((left, right) => compare(left.saleId, right.saleId)
    || compare(left.factId ?? '', right.factId ?? '')
    || compare(left.reason, right.reason))
  return { facts, sales, lines, issues, audit }
}
