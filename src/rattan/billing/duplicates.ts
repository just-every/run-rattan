import type { Book, Fact } from '../model.ts'

const day = 86_400_000

/** Other sales to the same customer within a day. */
export function sameDaySales(sales: Fact[], sale: Fact): Fact[] {
  return sales.filter(other => other.id !== sale.id && other.customer === sale.customer && other.mode === sale.mode &&
    Math.abs(Date.parse(other.occurredAt) - Date.parse(sale.occurredAt)) < day)
}

/** Payments the billing source delivered beside one that was recorded or moved here. One payment can arrive both ways. */
export function deliveredBeside(book: Book) {
  const billing = book.extra.billing?.[0] as { owned: string[]; mapped: { fact: Fact }[] } | undefined
  const recorded = new Set(billing?.mapped.map(row => row.fact.id))
  const delivered = new Set(billing?.owned.filter(id => !recorded.has(id)))
  if (!delivered.size) return []
  const refunded = new Map<string, number>()
  for (const fact of book.facts) if (fact.kind === 'refund') refunded.set(fact.saleId, (refunded.get(fact.saleId) ?? 0) + fact.cents)
  const customers = new Map<string, { here: Fact[]; there: Fact[] }>()
  for (const fact of book.facts) {
    if (fact.kind !== 'sale' || fact.cents <= (refunded.get(fact.id) ?? 0)) continue
    const own = customers.get(fact.customer) ?? { here: [], there: [] }
    own[delivered.has(fact.id) ? 'there' : 'here'].push(fact)
    customers.set(fact.customer, own)
  }
  return [...customers.values()].flatMap(({ here, there }) => there.flatMap(sale => {
    const saleIds = sameDaySales(here, sale).map(other => other.id)
    if (!saleIds.length) return []
    return [{ factId: sale.id, code: 'possible_duplicate', saleIds, next: 'The billing source delivered this payment. The customer has another one within a day under saleIds. ' +
      (saleIds.some(id => recorded.has(id)) ? 'If both are one payment, withdraw the one under saleIds with source.reconcile, data.corrections at 0 cents, then run commission.reconcile. '
        : 'If both are one payment, take this one off with source.reconcile: kind "refund", this saleId, its full cents and evidence that names the other. Then run commission.reconcile. ') +
      'Separate payments need no action.' }]
  }))
}

/** The same, only for sales these commission entries pay. */
export function duplicateNotices(book: Book, lines: { saleId: string; cents: number }[]) {
  const earning = new Set(lines.filter(line => line.cents > 0).map(line => line.saleId))
  const notices = earning.size ? deliveredBeside(book).filter(row => [row.factId, ...row.saleIds].some(id => earning.has(id))) : []
  return notices.length ? { notices } : {}
}
