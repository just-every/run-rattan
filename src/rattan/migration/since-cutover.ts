/** What happened here since the move that the old tool cannot know. A company that goes back enters it there. */
import { plan as ledger } from '../commission/ledger.ts'
import { termsChanges } from '../membership/levels.ts'
import type { Book } from '../model.ts'
import { sum } from '../payout/ledger.ts'
import { byId, type Rows } from './rows.ts'
import { stillOwed } from './still-owed.ts'

export const billedHere = (book: Book) => new Set(book.extra.billing?.[0]?.owned as string[] | undefined)

interface Move { id: string; rows: Rows; since: string; recordedBefore: string[] | undefined; left: Parameters<typeof stillOwed>[3] }

// Its own offerings and partners only, and none of its own last payments.
export function sinceCutover(book: Book, { id: migrationId, rows, since, recordedBefore, left }: Move, until: string) {
  const partners = new Set(rows.partners.map(row => row.id))
  const offerings = new Set(rows.terms.map(row => row.offering))
  const before = new Set(recordedBefore), billed = billedHere(book)
  const claims = byId(book.claims), batches = byId(book.batches)
  const creditOf = new Map(book.decisions.map(row => [row.saleId, row.claimId === null ? undefined : claims.get(row.claimId)?.partnerId]))
  // A credited payment can still earn nothing, for example after its last month. An amount not worked out yet stays null.
  const { lines, issues } = ledger(book)
  const open = new Set(issues.map(issue => issue.saleId))
  const earned = new Map<string, number>(), all = [...book.lines, ...lines]
  for (const line of all) earned.set(line.factId, sum([earned.get(line.factId) ?? 0, line.cents]))
  return {
    // A record dated before the cutover can still arrive after it.
    payments: book.facts.filter(fact => fact.mode === 'live' && fact.cents > 0 && offerings.has(fact.offering) && fact.occurredAt < until &&
      (fact.occurredAt > since || (billed.has(fact.id) && !before.has(fact.id))))
      .map(({ id, saleId, kind, customer, cents, occurredAt }) => {
        const partnerId = creditOf.get(saleId) ?? null
        return { id, saleId, kind, customer, cents, occurredAt, partnerId,
          commissionCents: partnerId === null || open.has(saleId) ? null : earned.get(id) ?? 0 }
      })
      .filter(row => row.partnerId === null || partners.has(row.partnerId)),
    receipts: book.receipts.flatMap(({ id, batchId, status, cents, evidence, occurredAt }) => {
      const partnerId = batches.get(batchId)?.partnerId
      // Its own transfer carries the reference made for it at the move. One that came back can be paid from here on the same batch.
      const theirs = evidence.endsWith(`(${batchId})`) && [`${migrationId}/paid/`, `${migrationId}/incumbent/`].some(own => batchId.startsWith(own))
      return partnerId && partners.has(partnerId) && occurredAt > since && !theirs
        ?[{ id, batchId, partnerId, status, cents, occurredAt }] : []
    }),
    levels: [...partners].flatMap(partnerId => termsChanges(book, partnerId)
      .filter(({ changedAt }) => Date.parse(changedAt) > Date.parse(since) && Date.parse(changedAt) < Date.parse(until))
      .map(({ previousTermsId, termsId, changedAt }) => ({ partnerId, previousTermsId, termsId, changedAt }))),
    owed: stillOwed(book, all, partners, left, until),
  }
}
