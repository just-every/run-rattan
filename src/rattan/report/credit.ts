import { assess, partnerLeft, type Assessment } from '../commission/calculation.ts'
import { decide } from '../decision/index.ts'
import type { Book, Fact } from '../model.ts'
import { nonblank, utc, type Filters } from './filters.ts'

export const usd = (row: object) => !('currency' in row) || row.currency === 'USD'
type Exception = { recordId: string; code: string; saleId?: string }

function exclusion(row: Assessment, blocked: Map<string, string>) {
  const { sale, firstSale, decision, claim, terms, effects, renewalDecision } = row
  const issue = blocked.get(sale.id)
  if (issue) return issue
  if (!decision) return 'missing_or_ambiguous_first_decision'
  if (decision.claimId === null) return 'unassigned_first_decision'
  const claimedAt = utc(claim?.occurredAt)
  if (!claim || !terms || !nonblank(terms.programme) || !claimedAt
    || claimedAt > utc(firstSale.occurredAt)!) return 'invalid_first_credit'
  if (![claim, terms, decision].every(usd) || (renewalDecision && !usd(renewalDecision))) return 'unsupported_currency'
  if (renewalDecision && renewalDecision.claimId !== claim.id) {
    return renewalDecision.claimId === null ? 'excluded_repeat' : 'conflicting_repeat'
  }
  if (!effects) return 'unresolved_collection'
  if (!effects.length) return row.reason === partnerLeft ? 'after_partner_left' : 'outside_renewal_term'
}

// Both activity and conversion need the first collection across the whole
// mode, before applying a start date or a partner filter. Their cutoffs can differ.
export function creditAtCutoff(book: Book, filters: Filters) {
  const exceptions: Exception[] = []
  const facts = new Map<string, Fact>()
  const blocked = new Map<string, string>()
  for (const fact of book.facts) {
    if (fact.mode !== filters.mode || !filters.asOf(fact.occurredAt)) continue
    const previous = facts.get(fact.id)
    if (previous) {
      // Native delivery replays already collapse at intake. Duplicate stored
      // IDs have no unique explanation. Keep the anchor but withhold credit.
      blocked.set(previous.saleId, 'duplicate_fact_id')
      blocked.set(fact.saleId, 'duplicate_fact_id')
      exceptions.push({ recordId: fact.id, code: 'duplicate_fact_id' })
      continue
    }
    if (!usd(fact)) blocked.set(fact.saleId, 'unsupported_currency')
    facts.set(fact.id, fact)
  }

  const scoped = { ...book, facts: [...facts.values()] }
  const result = assess(scoped)
  for (const issue of result.issues) {
    if (issue.factId) exceptions.push({ recordId: issue.factId, saleId: issue.saleId, code: 'invalid_fact' })
  }

  // A late claim can change the evaluated winner without updating either the
  // saved decision or its postings. Honour verified corrections through decide.
  const latest = new Map((book.extra.decision ?? []).map(row => [row.saleId, row]))
  const exclusions = new Map<string, string>()
  for (const row of result.sales.values()) {
    const { sale, firstSale, claim } = row
    const issue = exclusion(row, blocked) ?? exclusions.get(firstSale.id)
    const recorded = latest.get(sale.id)
    if (issue) exclusions.set(sale.id, issue)
    else if (claim && ((recorded && recorded.claimId !== claim.id)
      || (sale === firstSale && decide(scoped, sale.id).claimId !== claim.id))) {
      exclusions.set(sale.id, 'stale_credit_decision')
    }
  }
  return { ...result, observed: facts, latest, exceptions, exclusions }
}
