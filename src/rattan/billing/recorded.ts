import type { Book, Fact } from '../model.ts'
import { key } from './input.ts'
import type { StripeReceipt } from './stripe.ts'
import type { StripeScope } from './webhook.ts'

type Received = { mapped: { fact: Fact; receivedAt: string }[]; stripe: StripeReceipt[]; sources: (StripeScope | { sourceId: string; provider: 'mapped' })[] }

/** When this company's book first received a payment, or nothing for one it carried over without that time. */
export function paymentRecordedAt(book: Book, saleId: string): string | undefined {
  const billing = book.extra.billing?.[0] as Received | undefined
  const times = billing?.mapped.filter(row => row.fact.id === saleId).map(row => row.receivedAt) ?? []
  for (const source of billing?.sources ?? []) {
    if (!('account' in source)) continue
    for (const receipt of billing!.stripe) {
      if (receipt.sourceId === source.sourceId && receipt.observations.some(row => row.kind !== 'issue' && row.payment !== undefined
        && 'stripe:' + key(source.account, source.mode, 'payment', row.payment) === saleId)) times.push(receipt.receivedAt)
    }
  }
  return times.sort()[0]
}
