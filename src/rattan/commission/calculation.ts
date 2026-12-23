import { earnsNothing, endingChoice } from '../membership/ending.ts'
import { claimTermsId, rateTermsId, termsChanges } from '../membership/levels.ts'
import type { Book, Claim, Decision, Fact, Terms } from '../model.ts'

const day = 86_400_000
const modes = new Set(['shadow', 'test', 'live'])
const eventOrder = { sale: 0, refund: 1, dispute: 2, won: 3, lost: 3 }

export const renewalConflict = 'Renewal decision conflicts with the original entitlement'
export const partnerLeft = 'The partner had left, and the company chose that later payments earn it nothing'

export interface Issue {
  saleId: string
  factId?: string
  reason: string
}

interface Balance {
  basis: number
  cents: number
}

export interface Effect {
  fact: Fact
  before: Balance
  after: Balance
}

export interface Assessment {
  sale: Fact
  firstSale: Fact
  decision?: Decision
  renewalDecision?: Decision
  claim?: Claim
  terms?: Terms
  holdUntil?: number
  reason: string
  // An unresolved sale has no target balance. An ineligible sale has a zero target.
  effects: Effect[] | null
}

export function compare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function time(value: string): number {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)) return NaN
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 19) === value.slice(0, 19)
    ? parsed : NaN
}

function byOccurrence(left: Fact, right: Fact): number {
  return time(left.occurredAt) - time(right.occurredAt)
    || eventOrder[left.kind] - eventOrder[right.kind]
    || compare(left.id, right.id)
}

function nonnegative(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0
}

function nonempty(value: string): boolean {
  return typeof value === 'string' && value.length > 0
}

function hasText(value: string): boolean {
  return typeof value === 'string' && value.trim().length > 0
}

function groupKey(fact: Fact): string {
  return JSON.stringify([fact.customer, fact.offering, fact.mode])
}

function adjustmentScope(fact: Fact): string {
  return JSON.stringify([fact.saleId, groupKey(fact)])
}

function round(numerator: bigint, denominator: bigint): number {
  return Number((2n * numerator + denominator) / (2n * denominator))
}

function commission(sale: Fact, terms: Terms, basis: bigint): number {
  if (terms.bounty === 0) return round(basis * BigInt(terms.rateBps), 10_000n)
  if (terms.bountyRefund === 'full') return basis === BigInt(sale.cents) ? terms.bounty : 0
  return round(basis * BigInt(terms.bounty), BigInt(sale.cents))
}

function calculate(sale: Fact, terms: Terms, adjustments: Fact[], issues: Issue[]): Effect[] {
  const original = BigInt(sale.cents)
  let refunds = 0n
  let open = 0n
  let lost = 0n
  let balance = { basis: sale.cents, cents: commission(sale, terms, original) }
  const effects: Effect[] = [{ fact: sale, before: { basis: 0, cents: 0 }, after: balance }]

  for (const fact of adjustments) {
    const cents = BigInt(fact.cents)
    if (fact.kind === 'refund') refunds += cents
    if (fact.kind === 'dispute') open += cents
    if (fact.kind === 'won' || fact.kind === 'lost') {
      // A withdrawn resolution has nothing left to match.
      if (cents === 0n) continue
      if (cents > open) {
        issues.push({ saleId: sale.id, factId: fact.id, reason: 'Resolution has no matching open dispute amount' })
        continue
      }
      open -= cents
      if (fact.kind === 'lost') lost += cents
    }
    const remaining = original - refunds - open - lost
    const basis = remaining > 0n ? remaining : 0n
    const after = { basis: Number(basis), cents: commission(sale, terms, basis) }
    effects.push({ fact, before: balance, after })
    balance = after
  }
  return effects
}

function index<T>(records: T[], key: (record: T) => string): Map<string, T | null> {
  const result = new Map<string, T | null>()
  for (const record of records) {
    const id = key(record)
    result.set(id, result.has(id) ? null : record)
  }
  return result
}

function append<T>(map: Map<string, T[]>, key: string, item: T): void {
  const entries = map.get(key)
  if (entries) entries.push(item)
  else map.set(key, [item])
}

function validTerms(terms: Terms, sale: Fact): boolean {
  return terms.offering === sale.offering && time(terms.effectiveAt) <= time(sale.occurredAt)
    && nonnegative(terms.holdDays) && nonnegative(terms.renewalDays)
    && nonnegative(terms.rateBps) && terms.rateBps <= 10_000 && nonnegative(terms.bounty)
    && !(terms.rateBps > 0 && terms.bounty > 0)
    && (terms.bountyRefund === 'full' || terms.bountyRefund === 'prorate')
}

export function assess(book: Book) {
  const facts = new Map<string, Fact>()
  const sales = new Map<string, Assessment>()
  const issues: Issue[] = []
  const groups = new Map<string, Fact[]>()
  const blockedGroups = new Set<string>()
  const adjustments = new Map<string, Fact[]>()
  const invalidAdjustments = new Set<string>()
  const decisions = index(book.decisions, decision => decision.saleId)
  const claims = index(book.claims, claim => claim.id)
  const versions = index(book.terms, terms => terms.id)

  const seen = new Set<string>()
  for (const fact of book.facts) {
    if (seen.has(fact.id)) throw new Error('Fact IDs must be unique')
    seen.add(fact.id)
    const valid = nonempty(fact.id) && nonempty(fact.saleId) && nonempty(fact.customer)
      && nonempty(fact.offering) && hasText(fact.evidence) && modes.has(fact.mode)
      && Object.hasOwn(eventOrder, fact.kind) && Number.isFinite(time(fact.occurredAt))
      && nonnegative(fact.cents) && (fact.kind !== 'sale' || fact.id === fact.saleId)
    if (!valid) {
      issues.push({ saleId: fact.saleId, factId: fact.id, reason: 'Fact lacks valid collection or adjustment evidence' })
      if (fact.kind === 'sale') blockedGroups.add(groupKey(fact))
      else invalidAdjustments.add(adjustmentScope(fact))
      continue
    }
    facts.set(fact.id, fact)
  }

  for (const fact of [...facts.values()].sort(byOccurrence)) {
    if (fact.kind === 'sale') {
      if (fact.cents > 0) append(groups, groupKey(fact), fact)
      else sales.set(fact.id, { sale: fact, firstSale: fact, reason: 'No paid collection', effects: [] })
      continue
    }
    const sale = facts.get(fact.saleId)
    if (sale?.kind !== 'sale' || groupKey(sale) !== groupKey(fact)) {
      issues.push({ saleId: fact.saleId, factId: fact.id, reason: 'Adjustment has no sale with matching customer, offering and mode' })
      continue
    }
    if (sale.cents === 0) {
      if (fact.cents > 0) issues.push({ saleId: sale.id, factId: fact.id, reason: 'Adjustment refers to a zero collection' })
      continue
    }
    append(adjustments, sale.id, fact)
  }

  for (const [key, group] of groups) {
    const [firstSale] = group
    if (!firstSale) continue
    const decision = decisions.get(firstSale.id)
    const claim = typeof decision?.claimId === 'string' ? claims.get(decision.claimId) : undefined
    const changes = claim ? termsChanges(book, claim.partnerId) : [], ending = claim ? endingChoice(book, claim.partnerId) : undefined
    const terms = claim ? versions.get(claimTermsId(changes, claim)) : undefined
    for (const sale of group) {
      const renewal = sale !== firstSale
      const renewalDecision = renewal ? decisions.get(sale.id) : undefined
      const assessment: Assessment = { sale, firstSale, reason: '', effects: null }
      if (decision) assessment.decision = decision
      if (renewalDecision) assessment.renewalDecision = renewalDecision

      if (blockedGroups.has(key)) assessment.reason = 'First collection cannot be established from the available facts'
      else if (!decision) assessment.reason = 'Missing or ambiguous decision for the first collection'
      else if (decision.claimId === null) {
        assessment.reason = 'First collection has no attributed claim'
        assessment.effects = []
      } else if (!claim || !nonempty(claim.id) || !nonempty(claim.partnerId) || !hasText(claim.evidence)
        || claim.customer !== sale.customer || claim.offering !== sale.offering) {
        assessment.reason = 'Assigned claim lacks matching customer, offering, partner or evidence'
      } else if (!terms || !validTerms(terms, firstSale)) {
        assessment.reason = 'Assigned terms are missing, ambiguous, unsupported or ineffective at first collection'
      } else {
        // The first collection's terms fix how long this customer earns. The partner's level on the payment day fixes the rate.
        const rateId = rateTermsId(changes, claim, sale.occurredAt, versions)
        const rate = rateId === terms.id ? terms : versions.get(rateId)
        assessment.claim = claim
        assessment.terms = rate ?? terms
        const elapsed = time(sale.occurredAt) - time(firstSale.occurredAt)
        const holdUntil = time(sale.occurredAt) + (rate ?? terms).holdDays * day
        if (!rate || !validTerms(rate, sale)) assessment.reason = 'The terms of the partner’s level on the payment day are missing, ambiguous or ineffective'
        else if (!Number.isFinite(new Date(holdUntil).getTime())) assessment.reason = 'Hold exceeds the supported date range'
        else if (renewal && (terms.bounty > 0 || terms.renewalDays === 0 || elapsed > terms.renewalDays * day)) {
          assessment.reason = 'Collection is outside the assigned renewal term'
          assessment.effects = []
        } else if (earnsNothing(ending, sale)) {
          assessment.reason = partnerLeft
          assessment.effects = []
        } else if (renewalDecision?.claimId === null) {
          assessment.reason = 'Renewal decision excludes attribution'
          assessment.effects = []
        } else if (renewalDecision === null || (renewalDecision && renewalDecision.claimId !== claim.id)) {
          assessment.reason = renewalConflict
        } else if (invalidAdjustments.has(adjustmentScope(sale))) {
          assessment.reason = 'Collection has an invalid adjustment fact'
        } else {
          assessment.reason = renewal ? 'Eligible renewal under the original entitlement' : 'Eligible first collection'
          assessment.holdUntil = holdUntil
          assessment.effects = calculate(sale, rate, adjustments.get(sale.id) ?? [], issues)
        }
      }
      if (assessment.effects === null) issues.push({ saleId: sale.id, reason: assessment.reason })
      sales.set(sale.id, assessment)
    }
  }
  return { facts, sales, issues }
}
