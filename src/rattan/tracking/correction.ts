/**
 * A checkout can be recorded with the wrong code or link. A correction with a reason puts the right one in its place and
 * keeps what stood there. The claim the wrong one gave no longer earns once the sale is inspected again.
 */
import type { Book, Claim, Context, Data } from '../model.ts'

const cameBy = ['code', 'linkId', 'linkSource', 'clickedAt', 'consent'] as const
export const held = (record: Data) =>
  [record.code && 'code ' + record.code, record.linkId && 'link ' + record.linkId].filter(Boolean).join(' and ') || 'neither a code nor a link'

/** What of this sale is already listed for payment, or paid. A correction changes later statements, never these. */
export function inPayouts(book: Book, saleId: unknown) {
  const lines = new Map(book.lines.filter(line => line.saleId === saleId).map(line => [line.id, line.cents]))
  return book.batches.flatMap(batch => {
    const own = batch.lineIds.filter(id => lines.has(id))
    return own.length ? [{ batchId: batch.id, partnerId: batch.partnerId, cents: own.reduce((sum, id) => sum + lines.get(id)!, 0) }] : []
  })
}

export function correctCheckout(book: Book, kept: Data | undefined, checkout: Data, reason: string, ctx: Context): Data {
  if (!kept) throw new Error('There is no checkout record of this sale to correct. To record its first one leave out reason')
  const answer = () => {
    const alreadyInPayouts = inPayouts(book, kept.saleId)
    return { ...kept, alreadyInPayouts, next: 'Run tracking.inspect, claim.resolve and commission.reconcile for this sale. Until then the earlier credit stands.' +
      (alreadyInPayouts.length ? ' If the credit moves, what was paid comes off that partner’s later payouts. The right partner’s share is withheld as collection-reserved until that payment is recorded as failed or returned. Tell the owner.' : '') }
  }
  if (JSON.stringify(kept.data) === JSON.stringify(checkout)) return answer()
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
    ;(book.extra[withdrawn] ??= []).push({ claimId: claim.id, saleId: checkout.saleId, actor: ctx.actor, recordedAt: ctx.now })
  }
}
