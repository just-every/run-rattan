import { decide } from '../decision/index.ts'
import { namedSales } from '../many-sales.ts'
import type { Book, Data } from '../model.ts'
import { date, money } from '../view/frame.ts'
import { names } from '../view/ledger.ts'

function saleWords(book: Book, name: string, ids: string[]): string[] {
  const labels = names(book)
  const recorded = new Map(book.facts.filter(fact => fact.kind === 'sale').map(fact => [fact.id, fact]))
  const credit = (saleId: string) => {
    const { claimId } = decide(book, saleId)
    const partnerId = book.claims.find(claim => claim.id === claimId)?.partnerId
    return partnerId ? `, credit to ${labels.get(partnerId) ?? partnerId}` : ', credit to nobody'
  }
  let count = 0, total = 0
  const lines = ids.map(id => {
    const sale = recorded.get(id)
    if (!sale) return `${id}: no payment is recorded under this ID, so nothing is credited for it`
    count += 1
    total += sale.cents
    return `${id}: ${money(sale.cents)} from ${sale.customer} on ${date(sale.occurredAt)}`
      + (sale.mode === 'live' ? '' : ` (${sale.mode})`) + (name === 'claim.resolve' ? credit(id) : '')
  })
  return [`${count === 1 ? '1 sale' : `${count} sales`}, ${money(total)} in all`, ...lines]
}

function claimWords(book: Book, data: Data): string[] {
  const claim = book.claims.find(row => row.id === data.claimId)
  const customer = claim?.customer ?? data.customer
  const partner = names(book).get(claim?.partnerId ?? String(data.partnerId))
  return [
    ...partner ? [`Partner: ${partner}`] : [],
    ...customer ? [`Customer: ${customer}`] : [],
    ...claim ? [`Introduced on ${date(claim.occurredAt)} for ${claim.offering}`] : [],
  ]
}

/** What the records say about the IDs in a request. The person who decides it sees the request, not the records. */
export function requestWords(book: Book, name: string, data: Data): string[] {
  if (name === 'claim.record') return claimWords(book, data)
  if (name !== 'claim.resolve' && name !== 'tracking.inspect') return []
  const saleIds = namedSales(data)
  return saleIds ? saleWords(book, name, saleIds) : []
}
