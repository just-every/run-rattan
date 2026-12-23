/** A moved programme that returned to its old tool. That tool pays these partners, whatever the balance here still shows. */
import type { Book } from '../model.ts'

export function wentBack(book: Book, partnerId: unknown): boolean {
  return (book.extra.migration ?? []).some(row => {
    const activation = row.activation as { plan: { funding: { partnerId: string }[] } } | undefined
    return Boolean(row.carried && row.rollback && activation?.plan.funding.some(item => item.partnerId === partnerId))
  })
}
