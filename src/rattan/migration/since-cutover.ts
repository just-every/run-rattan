/** What happened here since the move that the old tool cannot know. A company that goes back enters it there. */
import { plan as ledger } from '../commission/ledger.ts'
import { endingChoice } from '../membership/ending.ts'
import { acceptedLater, termsChanges } from '../membership/levels.ts'
import type { Book, Receipt } from '../model.ts'
import { allocations, receiptTotal, snapshotsKey, sum, type Snapshot } from '../payout/ledger.ts'
import { paidThere } from '../payout/outside.ts'
import { byId, type Rows } from './rows.ts'
import { stillOwed } from './still-owed.ts'

export const billedHere = (book: Book) => new Set(book.extra.billing?.[0]?.owned as string[] | undefined)

/** Partners of a moved offering whom the old tool has no account for. Later terms for something else leave them on this list. */
export function joinedHere(book: Book, rows: Partial<Rows> | undefined) {
  const known = new Set(rows?.partners?.map(row => row.id)), offerings = new Set(rows?.terms?.map(row => row.offering))
  const sold = new Set(book.terms.filter(row => offerings.has(row.offering)).map(row => row.id))
  const brought = new Set(book.claims.filter(claim => offerings.has(claim.offering)).map(claim => claim.partnerId))
  return book.partners.filter(row => !known.has(row.id) && (sold.has(row.termsId) || brought.has(row.id)))
}

interface Move { id: string; rows: Rows; since: string; recordedBefore: string[] | undefined; left: Parameters<typeof stillOwed>[3] }

// The old tool marks one commission at a time as paid, so name what each transfer paid for. The parts add up to the transfer.
function covers(book: Book, receipt: Receipt) {
  const rows = (book.extra[snapshotsKey] as (Snapshot & Record<string, unknown>)[]).find(row => row.batchId === receipt.batchId)!.rows
  const same = book.receipts.filter(row => row.batchId === receipt.batchId)
  const before = receiptTotal(same.slice(0, same.indexOf(receipt)))
  const paid = new Map<string, number>()
  for (const [cents, sign] of [[before + receipt.cents, 1], [before, -1]]) {
    for (const { row, settled, appliedOffset } of allocations(rows, cents!)) {
      paid.set(row.factId, sum([paid.get(row.factId) ?? 0, sign! * (settled + appliedOffset)]))
    }
  }
  return [...paid].filter(([, commissionCents]) => commissionCents !== 0).map(([id, commissionCents]) => ({ id, commissionCents }))
}

// Its own offerings and partners only, and none of its own last payments.
export function sinceCutover(book: Book, { id: migrationId, rows, since, recordedBefore, left }: Move, until: string) {
  const partners = new Set(rows.partners.map(row => row.id))
  const offerings = new Set(rows.terms.map(row => row.offering))
  const before = new Set(recordedBefore), billed = billedHere(book)
  const claims = byId(book.claims), batches = byId(book.batches), people = byId(book.partners), plans = byId(book.terms)
  const named = (partnerId: string) => ({ partnerId, partnerName: people.get(partnerId)?.name ?? partnerId })
  const creditOf = new Map(book.decisions.map(row => [row.saleId, row.claimId === null ? undefined : claims.get(row.claimId)?.partnerId]))
  // A credited payment can still earn nothing, for example after its last month. An amount not worked out yet stays null.
  const { lines, issues } = ledger(book)
  const open = new Set(issues.map(issue => issue.saleId))
  const earned = new Map<string, number>(), all = [...book.lines, ...lines]
  for (const line of all) earned.set(line.factId, sum([earned.get(line.factId) ?? 0, line.cents]))
  // A record dated before the cutover can still arrive after it.
  const paymentsOf = (credited: (partnerId: string | null) => boolean) => book.facts.filter(fact => fact.mode === 'live' && fact.cents > 0 && offerings.has(fact.offering) && fact.occurredAt < until &&
      (fact.occurredAt > since || (billed.has(fact.id) && !before.has(fact.id))))
      .map(({ id, saleId, kind, customer, cents, occurredAt }) => {
        const partnerId = creditOf.get(saleId) ?? null
        return { id, saleId, kind, customer, cents, occurredAt, ...(partnerId === null ? { partnerId } : named(partnerId)),
          commissionCents: partnerId === null || open.has(saleId) ? null : earned.get(id) ?? 0 }
      })
      .filter(row => credited(row.partnerId))
  return {
    payments: paymentsOf(partnerId => partnerId === null || partners.has(partnerId)),
    receipts: book.receipts.flatMap(receipt => {
      const { id, batchId, status, cents, evidence, occurredAt } = receipt
      const partnerId = batches.get(batchId)?.partnerId
      // Its own transfer carries the reference made for it at the move. One that came back can be paid from here on the same batch.
      const theirs = evidence.endsWith(`(${batchId})`) && [`${migrationId}/paid/`, `${migrationId}/incumbent/`].some(own => batchId.startsWith(own))
      return partnerId && partners.has(partnerId) && occurredAt > since && !theirs
        ? [{ id, batchId, ...named(partnerId), status, cents, occurredAt, ...(status === 'settled' && { covers: covers(book, receipt) }) }] : []
    }),
    levels: [...partners].flatMap(partnerId => termsChanges(book, partnerId)
      .filter(({ changedAt }) => Date.parse(changedAt) > Date.parse(since) && Date.parse(changedAt) < Date.parse(until))
      .map(({ previousTermsId, termsId, changedAt }) => ({ ...named(partnerId), previousTermsId, previousProgramme: plans.get(previousTermsId)?.programme ?? null,
        termsId, programme: plans.get(termsId)?.programme ?? null, changedAt }))),
    // Accepted here for new customers only. The old tool would go on paying the share from before on them.
    newTerms: book.partners.filter(row => partners.has(row.id)).flatMap(partner => acceptedLater(book, partner)
      .filter(({ termsId, from }) => offerings.has(plans.get(termsId)!.offering) && Date.parse(from) > Date.parse(since))
      .map(({ previousTermsId, termsId, from }) => ({ ...named(partner.id), previousTermsId, previousRateBps: plans.get(previousTermsId)?.rateBps ?? null,
        termsId, rateBps: plans.get(termsId)!.rateBps, from }))),
    // Left here. The old tool still has the account open and would credit its customers' next payments.
    ended: book.partners.filter(row => partners.has(row.id) && row.endedAt !== undefined && Date.parse(row.endedAt) > Date.parse(since))
      .map(({ id, endedAt }) => ({ ...named(id), endedAt, laterPayments: endingChoice(book, id)?.laterPayments ?? 'earn' })),
    // Paid by hand from a balance that never moved here, so the old tool still shows it as open.
    paidByHand: book.batches.filter(batch => partners.has(batch.partnerId) && paidThere(batch) > 0)
      .map(batch => ({ batchId: batch.id, ...named(batch.partnerId), cents: paidThere(batch), occurredAt: batch.paidOutside!.occurredAt })),
    owed: stillOwed(book, all, partners, left, until).map(({ partnerId, ...cents }) => ({ ...named(partnerId), ...cents })),
    // Their links, customers and balance stay here.
    joinedHere: joinedHere(book, rows).map(({ id, termsId, acceptedAt }) => ({ ...named(id), termsId, acceptedAt,
      owedCents: stillOwed(book, all, new Set([id]), [], until)[0]?.owedCents ?? 0, payments: paymentsOf(partnerId => partnerId === id) })),
  }
}
