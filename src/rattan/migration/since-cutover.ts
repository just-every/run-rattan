/** What happened here since the move that the old tool cannot know. A company that goes back enters it there. */
import { plan as ledger } from '../commission/ledger.ts'
import type { Book, Fact, Receipt } from '../model.ts'
import { allocations, progress, receiptTotal, snapshotsKey, sum, type Snapshot } from '../payout/ledger.ts'
import { paidThere } from '../payout/outside.ts'
import { corrected } from './corrected.ts'
import { partnersSince } from './partners-since.ts'
import { byId, type Rows } from './rows.ts'
import { stillOwed } from './still-owed.ts'

export const billedHere = (book: Book) => new Set(book.extra.billing?.[0]?.owned as string[] | undefined)

/** Partners of a moved offering whom the old tool has no account for. Later terms for something else leave them on this list. */
export function joinedHere(book: Book, rows: Partial<Rows> | undefined) {
  // A partner who came with another move has that move's old tool.
  const moved = (book.extra.migration ?? []).filter(row => row.carried).map(row => row.rows as Rows)
  const known = new Set([rows, ...moved].flatMap(row => row?.partners?.map(partner => partner.id) ?? [])), offerings = new Set(rows?.terms?.map(row => row.offering))
  const sold = new Set(book.terms.filter(row => offerings.has(row.offering)).map(row => row.id))
  const brought = new Set(book.claims.filter(claim => offerings.has(claim.offering)).map(claim => claim.partnerId))
  return book.partners.filter(row => !known.has(row.id) && (sold.has(row.termsId) || brought.has(row.id)))
}

interface Move { id: string; origin: string; rows: Rows; since: string; recordedBefore: string[] | undefined; left: Parameters<typeof stillOwed>[3] }

const snapshotOf = (book: Book, batchId: string) =>
  (book.extra[snapshotsKey] as (Snapshot & Record<string, unknown>)[]).find(row => row.batchId === batchId)!

// The old tool marks one commission at a time as paid, so name what each transfer paid for. The parts add up to the transfer.
function covers(book: Book, receipt: Receipt) {
  const { rows } = snapshotOf(book, receipt.batchId)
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

// A transfer whose outcome nobody has recorded. Its sum still counts as owed, so paying that sum there as well would pay it twice.
function onTheWay(book: Book, partners: Set<string>) {
  return book.batches.filter(batch => batch.mode === 'live' && partners.has(batch.partnerId)).flatMap(batch => {
    const { pending, last, attemptRemainingCents } = progress({ batch, snapshot: snapshotOf(book, batch.id), receipts: book.receipts.filter(row => row.batchId === batch.id) })
    return pending ? [{ batchId: batch.id, partnerId: batch.partnerId, cents: attemptRemainingCents, evidence: last!.evidence, occurredAt: last!.occurredAt }] : []
  })
}

// Its own offerings, everything its partners earned, and none of its own last payments.
export function sinceCutover(book: Book, { id: migrationId, origin, rows, since, recordedBefore, left }: Move, until: string) {
  const partners = new Set(rows.partners.map(row => row.id))
  const offerings = new Set(rows.terms.map(row => row.offering))
  const before = new Set(recordedBefore), billed = billedHere(book)
  const claims = byId(book.claims), batches = byId(book.batches), people = byId(book.partners)
  const named = (partnerId: string) => ({ partnerId, partnerName: people.get(partnerId)?.name ?? partnerId })
  const creditOf = new Map(book.decisions.map(row => [row.saleId, row.claimId === null ? undefined : claims.get(row.claimId)?.partnerId]))
  // A credited payment can still earn nothing, for example after its last month. An amount not worked out yet stays null.
  const { lines, issues } = ledger(book)
  const open = new Set(issues.map(issue => issue.saleId))
  const earned = new Map<string, number>(), all = [...book.lines, ...lines]
  for (const line of all) earned.set(line.factId, sum([earned.get(line.factId) ?? 0, line.cents]))
  // A record dated before the cutover can still arrive after it. What a moved partner earned on another product is owed there too, and the old tool never had it.
  const missed = (fact: Fact) => offerings.has(fact.offering) ? fact.occurredAt > since || (billed.has(fact.id) && !before.has(fact.id))
    : partners.has(creditOf.get(fact.saleId) ?? '')
  const paymentsOf = (credited: (partnerId: string | null) => boolean) => book.facts.filter(fact => fact.mode === 'live' && fact.cents > 0 && fact.occurredAt < until && missed(fact))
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
    ...partnersSince(book, { id: migrationId, origin, rows, since }, until, named),
    corrected: corrected(book, fact => offerings.has(fact.offering) && !missed(fact) && !before.has(fact.id), { creditOf, earned, named }),
    onTheWay: onTheWay(book, partners).map(({ partnerId, ...row }) => ({ ...named(partnerId), ...row })),
    // Paid by hand from a balance that never moved here, so the old tool still shows it as open.
    paidByHand: book.batches.filter(batch => partners.has(batch.partnerId) && paidThere(batch) > 0)
      .map(batch => ({ batchId: batch.id, ...named(batch.partnerId), cents: paidThere(batch), occurredAt: batch.paidOutside!.occurredAt })),
    owed: stillOwed(book, all, partners, left, until).map(({ partnerId, ...cents }) => ({ ...named(partnerId), ...cents })),
    // Their links, customers and balance stay here.
    joinedHere: joinedHere(book, rows).map(({ id, termsId, acceptedAt }) => ({ ...named(id), termsId, acceptedAt,
      owedCents: stillOwed(book, all, new Set([id]), [], until)[0]?.owedCents ?? 0, payments: paymentsOf(partnerId => partnerId === id) })),
  }
}
