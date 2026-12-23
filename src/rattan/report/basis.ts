import { correctedAmounts } from '../billing/corrections.ts'
import { termsChanges } from '../membership/levels.ts'
import type { Book, Claim, Data, Fact, Line } from '../model.ts'
import { usd, type creditAtCutoff } from './credit.ts'
import { nonblank, sum, utc } from './filters.ts'

type Credit = ReturnType<typeof creditAtCutoff>
type Balance = Pick<Line, 'basis' | 'cents'>
type Posting = Balance & { id: string }
type History = { accrualId: string; facts: Map<string, Posting> }

function linked(audit: Data | null | undefined, previous: Posting | undefined, current: Posting, accrualId: string) {
  if (!audit || audit.accrualLineId !== accrualId || audit.previousLineId !== (previous?.id ?? null)
    || audit.priorBasis !== (previous?.basis ?? 0) || audit.priorCents !== (previous?.cents ?? 0)) return false
  const before = audit.before as Balance | undefined
  const after = audit.after as Balance | undefined
  return before && after && [before.basis, before.cents, after.basis, after.cents].every(Number.isSafeInteger)
    && after.basis - before.basis === current.basis && after.cents - before.cents === current.cents
}

// Accumulate in posting order, independently for each claim and source fact.
// A sale and its refund can cancel in total even if neither was reversed correctly.
function record(history: History, line: Line, sale: Fact, audit: Data | null | undefined, journaled: boolean,
  earlier: number[] = []) {
  const previous = history.facts.get(line.factId)
  const current = {
    id: line.id, basis: (previous?.basis ?? 0) + line.basis, cents: (previous?.cents ?? 0) + line.cents,
  }
  if (line.factId === sale.id) {
    const collected = current.basis === sale.cents || earlier.includes(current.basis)
    // Accept a reinstatement only after an exact reversal. An unlinked
    // second award cannot prove that the original entitlement was retired.
    if (previous?.basis) {
      // An evidenced correction restates the amount without a full reversal.
      const restated = journaled && earlier.length > 0 && collected
      if (!restated && (current.basis !== 0 || current.cents !== 0)) return false
    } else if (!collected || (previous && !journaled)) return false
  }
  if (journaled && !linked(audit, previous, current, history.accrualId)) return false
  history.facts.set(line.factId, current)
  return true
}

export function basisVerifier(book: Book, credit: Credit) {
  const corrected = correctedAmounts(book)
  const audits = new Map<unknown, Data | null>()
  for (const row of book.extra.commission ?? []) {
    audits.set(row.lineId, audits.has(row.lineId) ? null : row)
  }
  const invalid = new Set(credit.issues.filter(issue => issue.factId).map(issue => issue.saleId))
  const claims = new Map(book.claims.map(claim => [claim.id, claim]))
  // A claim is paid at its own terms or at those of a level its partner moved to later.
  const paysAt = (claim: Claim | undefined, termsId: string) => claim !== undefined && (termsId === claim.termsId ||
    termsChanges(book, claim.partnerId).some(change => change.termsId === termsId))
  const credited = (claimId: string, termsId: string) => JSON.stringify([claimId, termsId])

  return (sale: Fact, winner: Claim, lines: Line[]) => {
    const journaled = credit.latest.has(sale.id) || lines.some(line => audits.has(line.id))
    const current = credited(winner.id, credit.sales.get(sale.id)?.terms?.id ?? winner.termsId)
    const posted = new Map<string, History>()
    for (const line of lines) {
      const fact = credit.facts.get(line.factId)
      if (!fact || !nonblank(line.id) || !usd(line) || !paysAt(claims.get(line.claimId), line.termsId)
        || utc(line.occurredAt) !== utc(fact.occurredAt)) return false
      const key = credited(line.claimId, line.termsId)
      let history = posted.get(key)
      if (!history) {
        if (fact.kind !== 'sale') return false
        history = { accrualId: line.id, facts: new Map() }
        posted.set(key, history)
      }
      if (!record(history, line, sale, audits.get(line.id), journaled, corrected.get(sale.id))) return false
    }
    for (const [key, history] of posted) {
      if (key === current) continue
      for (const entry of history.facts.values()) if (entry.basis !== 0 || entry.cents !== 0) return false
    }
    const active = posted.get(current)?.facts
    if (active?.get(sale.id)?.basis !== sale.cents) return false

    // Standalone historical entries have no calculation journal. Native
    // balances must also match each current effect, including pending deltas.
    if (journaled) {
      const row = credit.sales.get(sale.id)
      if (invalid.has(sale.id) || credit.exclusions.has(sale.id)
        || row?.claim?.id !== winner.id || !row.effects?.length) return false
      for (const { fact, before, after } of row.effects) {
        const entry = active.get(fact.id)
        if ((entry?.basis ?? 0) !== after.basis - before.basis
          || (entry?.cents ?? 0) !== after.cents - before.cents) return false
      }
    }
    const net = sum(Array.from(active.values(), entry => entry.basis))
    return net >= 0 && net <= sale.cents
  }
}
