/** A moved programme that returned to its old tool. That tool pays these partners, whatever the balance here still shows. */
import type { Book, Data, Terms } from '../model.ts'

/** The move with this ID. Whoever takes the programme over later may not know the ID, so the refusal names the moves recorded here. */
export function recordedMove(book: Book, id: unknown): Data {
  const moves = (book.extra.migration ?? []).filter(row => row.type === 'snapshot'), found = moves.find(row => row.id === id)
  if (found) return found
  throw Error('unknown migrationId. ' + (moves.length ? 'Recorded here: ' + moves.map(row => `"${row.id}"${row.rollback ? ' (went back)' : row.activation ? ' (switched over)' : ''}`).join(', ')
    : 'No move is recorded here'))
}

/** An offer of moved terms closes when they go back. For someone who is to join here all the same, the company prepares a new one. */
export function offeredBeforeReturn(book: Book, offer: { termsId: string; at: string }): boolean {
  const terms = book.terms.find(row => row.id === offer.termsId)
  return (book.extra.migration ?? []).some(row => {
    const rollback = row.rollback as { at: string } | undefined, moved = row.rows as { terms: Terms[] }
    return Boolean(row.carried && rollback && Date.parse(offer.at) <= Date.parse(rollback.at)
      && moved.terms.some(own => own.offering === terms?.offering && own.track === terms.track))
  })
}

export function wentBack(book: Book, partnerId: unknown): boolean {
  return (book.extra.migration ?? []).some(row => {
    const activation = row.activation as { plan: { funding: { partnerId: string }[] } } | undefined
    return Boolean(row.carried && row.rollback && activation?.plan.funding.some(item => item.partnerId === partnerId))
  })
}
