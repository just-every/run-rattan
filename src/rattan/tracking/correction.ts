/**
 * A checkout can be recorded with the wrong code or link. A correction with a reason puts the right one in its place and
 * keeps what stood there. The claim the wrong one gave no longer earns once the sale is inspected again.
 */
import type { Book, Claim, Context, Data } from '../model.ts'
import { allocations, progress, snapshotsKey, sum, type Snapshot } from '../payout/ledger.ts'

const cameBy = ['code', 'linkId', 'linkSource', 'clickedAt', 'consent'] as const
export const held = (record: Data) =>
  [record.code && 'code ' + record.code, record.linkId && 'link ' + record.linkId].filter(Boolean).join(' and ') || 'neither a code nor a link'

/** What of this sale is listed for payment, or paid. A correction changes later statements, never these. */
export function inPayouts(book: Book, saleId: unknown) {
  const lines = new Map(book.lines.filter(line => line.saleId === saleId).map(line => [line.id, line.cents]))
  return book.batches.flatMap(batch => {
    if (!batch.lineIds.some(id => lines.has(id))) return []
    const listed = { batchId: batch.id, partnerId: batch.partnerId }
    const snapshot = (book.extra[snapshotsKey] as (Snapshot & Data)[] | undefined)?.find(row => row.batchId === batch.id)
    if (!snapshot) return [{ ...listed, cents: sum(batch.lineIds.map(id => lines.get(id) ?? 0)) }]
    const state = progress({ batch, snapshot, receipts: book.receipts.filter(row => row.batchId === batch.id) })
    // A payout that failed, or whose rest moved to a later one, keeps only what was really paid on it.
    const open = !snapshot.supersededBy && state.last?.status !== 'failed'
    const cents = sum(allocations(snapshot.rows, state.settledCents).filter(({ row }) => row.saleId === saleId)
      .map(({ row, settled, appliedOffset }) => open ? row.remainingCents : settled + appliedOffset))
    return cents ? [{ ...listed, cents }] : []
  })
}

/** A record that a correction already took away, sent again by a repeated import. It must not come back that way. */
export const takenAway = (kept: Data, same: (data: unknown) => boolean) => ((kept.corrections ?? []) as { previous: Data }[])
  .some(({ previous }) => same(previous.data) || ((previous.additions ?? []) as Data[]).some(row => same(row.data)))

export function correctCheckout(book: Book, kept: Data | undefined, checkout: Data, reason: string, ctx: Context): Data {
  if (!kept) throw new Error('There is no checkout record of this sale to correct. To record its first one leave out reason')
  const answer = () => {
    const alreadyInPayouts = inPayouts(book, kept.saleId)
    return { ...kept, alreadyInPayouts, next: 'Run tracking.inspect, claim.resolve and commission.reconcile for this sale. Until then the earlier credit stands.' +
      (alreadyInPayouts.length ? ' If the credit moves, what was paid comes off that partner’s later payouts. The right partner’s share is withheld as collection-reserved until it has come off, or that payment is recorded as failed or returned. Tell the owner.' : '') }
  }
  const same = (data: unknown) => JSON.stringify(data) === JSON.stringify(checkout)
  // Each correction put in place what the next one took away, and the last one what stands now.
  const made = (kept.corrections ?? []) as { reason: string; previous: Data }[]
  if (made.some((row, at) => row.reason === reason && same((made[at + 1]?.previous ?? kept).data))) return answer()
  if (same(kept.data) && !kept.additions) return answer()
  if (kept.occurredAt !== checkout.occurredAt) throw new Error(`A correction changes the code or the link and keeps the time. This checkout is recorded at ${kept.occurredAt}`)
  if (cameBy.every(key => kept[key] === checkout[key])) throw new Error(`Nothing to correct. The checkout record of this sale already holds ${held(kept)}`)
  const { corrections = [], ...previous } = structuredClone(kept)
  for (const key of Object.keys(kept)) delete kept[key]
  Object.assign(kept, { ...checkout, data: checkout, actor: ctx.actor, recordedAt: ctx.now,
    corrections: [...corrections as Data[], { reason, previous, actor: ctx.actor, recordedAt: ctx.now }] })
  return answer()
}

const withdrawn = 'tracking.withdrawn'
export const withdrawnClaims = (book: Book): Set<unknown> => new Set(book.extra[withdrawn]?.map(row => row.claimId))

export function withdrawClaim(book: Book, claimId: string, saleId: unknown, ctx: Context): void {
  ;(book.extra[withdrawn] ??= []).push({ claimId, saleId, actor: ctx.actor, recordedAt: ctx.now })
}

/** Claims an earlier look at this checkout gave, by a code or a link that no longer stands on it. */
export function withdrawClaims(book: Book, checkout: Data, outcomes: Data[], current: string | null, ctx: Context): void {
  const already = withdrawnClaims(book)
  for (const { claimId, candidates } of outcomes) {
    const claim: Claim | undefined = book.claims.find(row => row.id === claimId)
    if (!claim || claim.id === current || already.has(claim.id)) continue
    const by = (candidates as Data[]).find(row => row.kind === claim.kind && row.partnerId === claim.partnerId)
    const stands = claim.kind === 'code' ? checkout.code === by?.identifier
      : checkout.linkId === by?.identifier && claim.occurredAt === (checkout.linkSource === 'click' ? checkout.clickedAt : checkout.occurredAt)
    if (stands) continue
    already.add(claim.id)
    withdrawClaim(book, claim.id, checkout.saleId, ctx)
  }
}
