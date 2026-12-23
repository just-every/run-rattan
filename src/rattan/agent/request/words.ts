import type { ApprovalSummary } from '../../../modules/agent-door/index.ts'
import type { Book, Context, Data, Fact } from '../../model.ts'
import type { History } from '../../payout/ledger.ts'
import { names } from '../../view/ledger.ts'

/** A company call as the person who answers it has to see it: the saved records, what was sent and who sent it. */
export interface Asked { book: Book; data: Data; ctx: Context; payout?: { item: History; evidence: string } }
/** The same call with what it did to a copy of the records, so a person reads the outcome their yes gives. */
export interface Tried extends Asked { after: Book; result: Data }
export type Words = (tried: Tried) => ApprovalSummary

/** A sum with its currency. Rattan keeps US dollars only. */
export const usd = (cents: number) => (cents < 0 ? '-' : '') + 'USD ' +
  (Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Text from a record or an agent on one line, so it cannot add a line of its own to the request. */
export function plain(value: unknown, most = 200): string {
  const text = [...String(value ?? '').replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim()]
  return text.length > most ? text.slice(0, most - 1).join('') + '…' : text.join('')
}
export function day(value: unknown): string {
  const at = new Date(String(value))
  return Number.isFinite(at.getTime()) ? at.toLocaleDateString('en-US', { dateStyle: 'medium', timeZone: 'UTC' }) : plain(value)
}
export const count = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
export const sum = (rows: Iterable<{ cents: number }>) => [...rows].reduce((total, row) => total + row.cents, 0)

const kinds: Record<Fact['mode'], string> = { live: '', test: ' (test)', shadow: ' (comparison only)' }
export const modeNote = (mode: unknown) => kinds[mode as Fact['mode']] ?? ''
/** Real money is never added to test or comparison amounts. */
export const byMode = <T extends { mode: Fact['mode'] }>(rows: T[], line: (rows: T[]) => string) =>
  (['live', 'test', 'shadow'] as const).flatMap(mode => {
    const some = rows.filter(row => row.mode === mode)
    return some.length ? [line(some) + modeNote(mode)] : []
  })

// A request names many rows of one book, so index each book once.
function once<T>(index: (book: Book) => T): (book: Book) => T {
  const known = new WeakMap<Book, T>()
  return book => {
    if (!known.has(book)) known.set(book, index(book))
    return known.get(book)!
  }
}
const partnerNames = once(names)
export const recorded = once(book => new Map(book.facts.map(fact => [fact.id, fact])))
export function partnerName(book: Book, id: unknown): string {
  return plain(partnerNames(book).get(String(id)) ?? id)
}
export const saleWords = (sale: Fact) =>
  `${plain(sale.id)}: ${usd(sale.cents)} from ${plain(sale.customer)} on ${day(sale.occurredAt)}${modeNote(sale.mode)}`

/** The page shows a figure called "Policy amount" above every request about money. A person would read it as the price of their yes. */
export const amountMeans = {
  programme: 'Policy amount: all sales and commissions on record added up, only to check them against your company’s limits. Your yes does not charge or pay that sum.',
  payout: 'Policy amount: the whole payout, only to check it against your company’s limits. Your yes does not charge or pay that sum.',
  partner: 'Policy amount: only for checking the company’s limits. It is not a price, and a yes charges and pays nothing.',
}

const most = 500
/** One line each. The sums above a list always count every row, also the ones it leaves out. */
export function listed(lines: string[]): { text?: string } {
  const shown = lines.length > most ? [...lines.slice(0, most), `and ${lines.length - most} more, counted above`] : lines
  return shown.length ? { text: shown.join('\n') } : {}
}
