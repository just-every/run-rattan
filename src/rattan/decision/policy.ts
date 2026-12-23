import { correctedAmounts } from '../billing/corrections.ts'
import { paymentRecordedAt } from '../billing/recorded.ts'
import { claimTermsId, joinedAt, termsChanges, termsInForce } from '../membership/levels.ts'
import { precedences, type Book, type Claim, type Data, type Decision, type Fact, type Terms } from '../model.ts'
import { withdrawnClaims } from '../tracking/correction.ts'
import { sameSubject } from './near.ts'

type Check =
  | { status: 'eligible'; terms: Terms }
  | { status: 'excluded' | 'unresolved'; reason: string }

export interface Candidate {
  claim: Claim
  check: Check
  /** Only on a partner's own entry with an earlier date: when it was entered, which is when it starts to count. */
  countsFrom?: string
}

type Eligible = Candidate & { check: { status: 'eligible'; terms: Terms } }

const day = 86_400_000

export function hasEvidence(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function time(value: unknown): number {
  return typeof value === 'string' ? Date.parse(value) : NaN
}

// The company vouches for the date of what it records. A partner's own entry counts from when it was entered.
export function countsFrom(book: Book, claim: Claim): string {
  const own = (book.extra['claims.submissions'] ?? []).find(row => row.id === claim.id && row.recordedBy === claim.actor)
  return own && typeof own.recordedAt === 'string' && time(own.recordedAt) > time(claim.occurredAt) ? own.recordedAt : claim.occurredAt
}

function order(a: { occurredAt: string; id: string }, b: typeof a): number {
  const left = time(a.occurredAt)
  const right = time(b.occurredAt)
  if (left < right) return -1
  if (left > right) return 1
  if (Number.isFinite(left) !== Number.isFinite(right)) return Number.isFinite(left) ? -1 : 1
  if (a.id === b.id) return 0
  return a.id < b.id ? -1 : 1
}

export function findSale(book: Book, saleId: string): Fact | undefined {
  return book.facts.find(fact => fact.id === saleId && fact.saleId === saleId && fact.kind === 'sale')
}

function collected(fact: Fact): boolean {
  return fact.kind === 'sale' && fact.id === fact.saleId
    && fact.customer.length > 0 && fact.offering.length > 0
    && (fact.mode === 'live' || fact.mode === 'test' || fact.mode === 'shadow')
    && Number.isSafeInteger(fact.cents) && fact.cents > 0
    && Number.isFinite(time(fact.occurredAt)) && hasEvidence(fact.evidence)
}

const eligibility = 'decision.eligibility'

// A withdrawal keeps the original finding on file and stops it applying.
function standing(rows: Data[]) {
  const withdrawn = new Set(rows.filter(row => row.kind === 'withdrawn').map(row => row.withdraws))
  return rows.filter(row => row.kind !== 'withdrawn' && !withdrawn.has(row.id))
}

export function recordExclusion(book: Book, claim: Claim, finding: Data) {
  const { partnerId, customer, offering } = claim
  const rows = book.extra[eligibility] ??= []
  if (rows.some(row => row.id === finding.id)) throw new Error('Exclusion ID is already in use')
  rows.push({ ...finding, claimId: claim.id, customer, offering, partnerId })
}

export function withdrawExclusion(book: Book, claim: Claim, withdraws: string, finding: Data) {
  const rows = book.extra[eligibility] ?? []
  if (!standing(rows).some(row => row.id === withdraws && row.claimId === claim.id)) {
    throw new Error('reinstates must name a current exclusion recorded on this claim')
  }
  rows.push({ ...finding, kind: 'withdrawn', withdraws, claimId: claim.id })
}

// Customers and offerings whose recorded rulings an exclusion, its withdrawal, a corrected amount or a corrected checkout may have changed.
export function reconsidered(book: Book): (sale: Fact) => boolean {
  const subject = (row: Data | Fact | Claim) => JSON.stringify([row.customer, row.offering])
  const corrected = correctedAmounts(book)
  const withdrawn = withdrawnClaims(book)
  const subjects = new Set([...book.extra[eligibility] ?? [], ...book.facts.filter(fact => corrected.has(fact.id)),
    ...withdrawn.size ? book.claims.filter(claim => withdrawn.has(claim.id)) : []].map(subject))
  return sale => subjects.has(subject(sale))
}

// The evidence can change after credit was given. Only sales with a recorded finding are evaluated again.
export function creditExcluded(book: Book, sale: Fact, claimId: string): boolean {
  if (withdrawnClaims(book).has(claimId)) return true
  if (!standing(book.extra[eligibility] ?? []).some(row =>
    row.customer === sale.customer && row.offering === sale.offering)) return false
  return evaluatePolicy(book, sale).candidates.some(({ claim, check }) =>
    claim.id === claimId && check.status === 'excluded')
}

function eligibilityFlags(book: Book, sale: Fact) {
  const saleTime = time(sale.occurredAt)
  return standing(book.extra[eligibility] ?? []).filter(flag =>
    flag.customer === sale.customer && flag.offering === sale.offering
    && typeof flag.id === 'string' && flag.id.length > 0
    && hasEvidence(flag.evidence) && time(flag.occurredAt) <= saleTime
    && (flag.kind === 'existing_opportunity'
      || (flag.kind === 'self_referral' && typeof flag.partnerId === 'string')))
}

function isNamed(claim: Claim): boolean {
  return claim.kind === 'introduction' || claim.kind === 'registration'
}

function assess(
  book: Book,
  claim: Claim,
  counted: number,
  saleTime: number,
  onFile: number,
  flags: ReturnType<typeof eligibilityFlags>,
  withdrawn: Set<unknown>,
): Check {
  if (withdrawn.has(claim.id)) return { status: 'excluded', reason: 'The code or link behind this claim was corrected on the checkout.' }
  const claimTime = time(claim.occurredAt)
  if (claimTime > saleTime) {
    return { status: 'excluded', reason: 'The claim occurred after the first collected sale.' }
  }
  if (counted > onFile) {
    return { status: 'excluded', reason: 'The partner entered this claim after the first collected sale was on file. '
      + 'The company can credit an earlier introduction by recording it with its own evidence under a new claim ID.' }
  }
  if (!Number.isFinite(claimTime) || !hasEvidence(claim.evidence)) {
    return { status: 'unresolved', reason: 'The claim is missing dated source evidence.' }
  }
  if (flags.some(flag => flag.kind === 'self_referral' && flag.partnerId === claim.partnerId)) {
    return { status: 'excluded', reason: 'Verified eligibility evidence identifies a self-referral.' }
  }
  if (flags.some(flag => flag.kind === 'existing_opportunity' && time(flag.occurredAt) <= counted)) {
    return { status: 'excluded', reason: 'A verified CRM opportunity already existed when the claim occurred.' }
  }

  const partner = book.partners.find(row => row.id === claim.partnerId)
  const termsId = claimTermsId(termsChanges(book, claim.partnerId), claim)
  const terms = book.terms.find(row => row.id === termsId)
  if (!partner || !terms || !hasEvidence(partner.evidence)) {
    return { status: 'unresolved', reason: 'The membership, acceptance evidence or assigned terms are missing.' }
  }
  const effective = time(terms.effectiveAt)
  const accepted = time(partner.acceptedAt)
  const ended = partner.endedAt === undefined ? Infinity : time(partner.endedAt)
  if (!Number.isFinite(accepted) || !Number.isFinite(effective) || Number.isNaN(ended)
    || !Number.isSafeInteger(terms.windowDays) || terms.windowDays < 0
    || !precedences.includes(terms.precedence)) {
    return { status: 'unresolved', reason: 'The assigned terms or membership dates cannot be evaluated.' }
  }
  if (terms.offering !== claim.offering
    || (isNamed(claim) ? terms.track !== 'agency' : terms.track !== 'affiliate')
    || !(isNamed(claim) || claim.kind === 'link' || claim.kind === 'code')) {
    return { status: 'excluded', reason: 'The offering or claim kind is outside the assigned terms.' }
  }
  const inForce = termsInForce(book, partner, claim.occurredAt)
  if (effective > claimTime || (inForce === terms.id && time(joinedAt(book, partner)) > claimTime)) {
    return { status: 'excluded', reason: 'The assigned terms were not effective and accepted at the claim time.' }
  }
  // A dated claim retains its original terms when a later acceptance replaces them.
  if (inForce !== terms.id && accepted <= claimTime) {
    return { status: 'unresolved', reason: 'The recorded acceptance does not establish the assigned terms.' }
  }
  if (ended <= saleTime) {
    return { status: 'excluded', reason: 'The membership ended before attribution could be established.' }
  }
  if (saleTime - claimTime > terms.windowDays * day) {
    return { status: 'excluded', reason: 'The attribution window had expired by the first collected sale.' }
  }
  return { status: 'eligible', terms }
}

function sameEntitlement(a: Eligible, b: Eligible): boolean {
  return a.claim.partnerId === b.claim.partnerId && a.check.terms.id === b.check.terms.id
}

// The lowest rank wins, and the earliest claim among equals.
function rank(claim: Claim, precedence: Terms['precedence']): number {
  if (precedence === 'first') return 0
  if (precedence === 'introduction') return isNamed(claim) ? 0 : 1
  if (precedence === 'introduction-code-link') return isNamed(claim) ? 0 : claim.kind === 'code' ? 1 : 2
  return claim.kind === 'code' ? 0 : isNamed(claim) ? 2 : 1
}

function select(eligible: Eligible[], precedence: Terms['precedence']): Eligible | undefined {
  const best = Math.min(...eligible.map(({ claim }) => rank(claim, precedence)))
  const ranked = eligible.filter(({ claim }) => rank(claim, precedence) === best)
  const first = ranked[0]
  const from = (row: Candidate) => time(row.countsFrom ?? row.claim.occurredAt)
  if (ranked.some(row => from(row) === from(first) && !sameEntitlement(row, first))) {
    return undefined
  }
  return first
}

// The customer is known from the first of its payments the company had on file, in whatever order they were recorded.
// A record withdrawn at 0 cents still says so for the one that took its place.
function onFileSince(book: Book, first: Fact): string {
  if (!paymentRecordedAt(book, [first.id])) return first.occurredAt
  const known = book.facts.filter(fact => fact.kind === 'sale' && fact.mode === first.mode && (fact.cents > 0
    ? fact.customer === first.customer && fact.offering === first.offering
    : sameSubject(fact, first) && Math.abs(time(fact.occurredAt) - time(first.occurredAt)) < day))
  return paymentRecordedAt(book, known.map(fact => fact.id)) ?? first.occurredAt
}

export function evaluatePolicy(book: Book, sale: Fact) {
  const collectedSale = collected(sale)
  let firstSale = sale
  if (collectedSale) {
    for (const fact of book.facts) {
      if (fact.customer === sale.customer && fact.offering === sale.offering && fact.mode === sale.mode
        && collected(fact) && order(fact, firstSale) < 0) firstSale = fact
    }
  }

  const flags = collectedSale ? eligibilityFlags(book, firstSale) : [], withdrawn = withdrawnClaims(book)
  const matching = collectedSale ? book.claims
    .filter(claim => claim.customer === sale.customer && claim.offering === sale.offering)
    .map(claim => ({ claim, from: countsFrom(book, claim) }))
    .sort((a, b) => order({ id: a.claim.id, occurredAt: a.from }, { id: b.claim.id, occurredAt: b.from })) : []
  const saleTime = time(firstSale.occurredAt)
  const onFile = matching.some(({ claim, from }) => from !== claim.occurredAt && time(from) > saleTime)
    ? time(onFileSince(book, firstSale)) : saleTime
  const candidates: Candidate[] = matching.map(({ claim, from }) => ({
    claim, check: assess(book, claim, time(from), saleTime, onFile, flags, withdrawn), ...(from === claim.occurredAt ? {} : { countsFrom: from }),
  }))
  const decision: Decision = {
    saleId: sale.id, claimId: null, considered: candidates.map(({ claim }) => claim.id),
    reason: collectedSale ? 'No matching claim qualifies under the assigned terms.'
      : 'The sale lacks evidence of a positive collected amount.',
  }
  const result = { firstSale, flags, candidates, decision }

  if (candidates.some(({ check }) => check.status === 'unresolved')) {
    decision.reason = 'Eligibility evidence is incomplete for a matching claim.'
    return result
  }
  const eligible = candidates.filter((item): item is Eligible => item.check.status === 'eligible')
  if (!eligible.length) {
    if (candidates.some(({ claim, countsFrom }) => time(claim.occurredAt) <= saleTime && time(countsFrom) > onFile)) {
      decision.reason += ' A partner entered a claim once the sale was on file. Read claim.explain.'
    }
    return result
  }

  const rules = [...new Set(eligible.map(({ check }) => check.terms.precedence))]
  const selections = rules.map(rule => select(eligible, rule))
  const first = selections[0]
  if (!first || selections.some(winner => !winner)) {
    decision.reason = 'Equally ranked claims leave the entitlement unresolved.'
  } else if (selections.some(winner => winner && !sameEntitlement(first, winner))) {
    decision.reason = 'Applicable precedence rules disagree on the entitlement.'
  } else {
    decision.claimId = first.claim.id
    decision.reason = `Eligible ${first.claim.kind} claim selected under ${rules.join(' and ')} precedence.`
      + (time(first.countsFrom) > saleTime ? ' The partner entered it after the first payment.' : '')
  }
  return result
}

// Why one considered claim did or did not earn the entitlement. Partner-facing
// wording names only the kind of claim that ranked ahead, never its record.
export function candidateOutcome(candidate: Candidate, decision: Decision, candidates: Candidate[], corrected: boolean) {
  const { claim, check } = candidate
  if (decision.claimId === claim.id) return {
    outcome: 'credited' as const, reason: decision.reason,
    partnerReason: corrected ? 'An evidenced correction credited this claim.' : 'The recorded decision credited this claim.',
  }
  if (check.status !== 'eligible') return { outcome: 'not_credited' as const, reason: check.reason, partnerReason: check.reason }
  const winner = candidates.find(row => row.claim.id === decision.claimId)
  if (!winner) return { outcome: 'unresolved' as const, reason: decision.reason, partnerReason: null }
  const precedence = check.terms.precedence
  const partnerReason = corrected ? 'An evidenced correction awarded credit to another eligible claim.'
    : rank(winner.claim, precedence) < rank(claim, precedence)
      ? isNamed(winner.claim) ? 'A named introduction ranks ahead of link and code claims under these terms.'
        : winner.claim.kind === 'link' ? 'A link claim ranks ahead of a named introduction under these terms.'
          : `A code used at checkout ranks ahead of ${precedence === 'code' ? 'other claims' : 'a link'} under these terms.`
      : 'An earlier eligible claim ranks ahead under these terms.'
  return {
    outcome: 'not_credited' as const,
    reason: `${partnerReason} Credited claim ${winner.claim.id} (${winner.claim.kind}, ${winner.claim.occurredAt}, terms ${winner.claim.termsId}).`,
    partnerReason,
  }
}
