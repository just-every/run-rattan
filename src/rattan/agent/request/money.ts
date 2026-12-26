import type { Contested } from '../../decision/rivals.ts'
import type { Book, Data, Fact, Line, PaidOutside } from '../../model.ts'
import { progress, type Row } from '../../payout/ledger.ts'
import type { Undecided } from '../../payout/undecided.ts'
import { amountMeans, byMode, count, day, listed, modeNote, partnerName, plain, recorded, sum, usd, type Words } from './words.ts'

/** Who else claims these sales, and why they do not earn, before the yes that credits or pays one partner. */
function rivals(result: Data) {
  const rows = (result.alsoClaimed ?? []) as Contested[]
  const sales = new Set(rows.flatMap(row => row.saleIds)).size, others = [...new Set(rows.flatMap(row => row.alsoClaimedBy.map(rival => plain(rival.partnerName))))]
  return {
    items: rows.length ? [`Look first: ${others.length > 3 ? count(others.length, 'other partner') : others.join(', ')} also claimed ${count(sales, 'sale')} in here`] : [],
    lines: rows.flatMap(row => row.alsoClaimedBy.map(rival => `Also claimed: ${plain(rival.partnerName)}, ${rival.kind} on ${day(rival.occurredAt)}${rival.enteredAt ? `, which it entered itself on ${day(rival.enteredAt)}` : ''}, for ${plain(row.customer)}, ` +
      `sale ${row.saleIds.slice(0, 5).map(id => plain(id)).join(', ')}${row.saleIds.length > 5 ? ` and ${row.saleIds.length - 5} more` : ''}. ` +
      `Credited to ${plain(row.partnerName)}. ${rival.reason}${rival.disputedAt ? ` Disputed on ${day(rival.disputedAt)}, no ruling since.` : ''}`)),
  }
}

/** A payment that was recorded by hand and that the billing source delivered as well. */
function pairs(result: Data) {
  const notices = (result.notices ?? []) as { factId: string; saleIds: string[] }[]
  return {
    items: notices.length ? [`May be one payment recorded twice: ${count(notices.length, 'sale')}`] : [],
    lines: notices.map(({ factId, saleIds }) => `Check first: sale ${plain(factId)} and ${saleIds.slice(0, 5).map(id => plain(id)).join(', ')} are from the same customer within a day. They may be one payment.`),
  }
}

const post: Words = ({ book, result }) => {
  const { lines, issues } = result as { lines: Line[]; issues: { saleId: string; reason: string }[] }, twice = pairs(result)
  const facts = recorded(book)
  const partners = [...new Set(lines.map(line => line.partnerId))], posted = new Set(lines.map(line => line.saleId))
  const left = issues.filter(issue => !posted.has(issue.saleId)), doubtful = issues.filter(issue => posted.has(issue.saleId))
  const sales = (rows: { saleId: string }[]) => count(new Set(rows.map(row => row.saleId)).size, 'sale')
  const claimed = rivals(result)
  return { target: { id: 'programme' }, items: [
    'Post earned commissions and adjustments. No funds move.',
    ...lines.length ? byMode(lines, rows => `${usd(sum(rows))} for ${sales(rows)}`) : ['Nothing new to post'],
    ...partners.slice(0, 20).flatMap(id => byMode(lines.filter(line => line.partnerId === id), rows =>
      `${partnerName(book, id)}: ${usd(sum(rows))} for ${sales(rows)}`)),
    ...partners.length > 20 ? [`and ${count(partners.length - 20, 'more partner')}, listed below by sale`] : [],
    ...doubtful.length ? [`Posted although something is open: ${sales(doubtful)}`] : [],
    ...left.length ? [`Left out until resolved: ${sales(left)}`] : [],
    ...twice.items,
    ...claimed.items,
  ], ...listed([
    ...claimed.lines,
    ...twice.lines,
    ...doubtful.map(issue => `Check first: sale ${plain(issue.saleId)}. ${plain(issue.reason, 1000)}`),
    ...lines.map(line => {
      const fact = facts.get(line.factId), what = fact && fact.kind !== 'sale' ? `, ${line.reason.toLowerCase()} on` : ' on'
      return `${partnerName(book, line.partnerId)}: ${usd(line.cents)}${what} sale ${plain(line.saleId)}` +
        `${fact ? ` from ${plain(fact.customer)}, ${usd(fact.cents)}` : ''}, ${day(line.occurredAt)}, payable from ${day(line.maturesAt)}${modeNote(line.mode)}`
    }),
    ...left.map(issue => `Left out: sale ${plain(issue.saleId)}. ${plain(issue.reason, 1000)}`),
  ]) }
}

const holds: Record<NonNullable<Row['hold']>, string> = {
  immature: 'still in its waiting time', 'after-cutoff': 'after the last day of this payout', 'missing-terms': 'its terms are missing',
  'missing-source': 'its payment evidence is missing', 'changed-scope': 'it belongs to another payout',
  'collection-reserved': 'another partner was already paid for this sale', 'pending-offset': 'a refund has to be taken off first',
  'manual-review': 'the company reviews this refund after settlement with the partner',
  'nonpositive-balance': 'refunds are as large as the commission', 'below-minimum': 'below the smallest payout',
}
function rowWords(book: Book, row: Row) {
  const sale = recorded(book).get(row.saleId)
  return `Sale ${plain(row.saleId)}${sale ? ` from ${plain(sale.customer)}, ${usd(sale.cents)}` : ''}, ${day(row.occurredAt)}: ${usd(row.remainingCents)}` +
    (row.hold ? `, not in this payout: ${holds[row.hold]}` : '')
}
const payoutName = (book: Book, { partnerId, mode, cents }: { partnerId: string; mode: Fact['mode']; cents: number }) =>
  `${partnerName(book, partnerId)}, ${mode} payout of ${usd(cents)}`

type Prepared = { partnerId: string; mode: Fact['mode']; cents: number; cutoff: string; offsetCents: number; lines: Row[]; withheld: Row[]
  outstandingCents: number; undecided?: Undecided[]; paidOutside?: PaidOutside; paidAtOldTool?: { cents: number; stillOpenCents: number } }
const prepare: Words = ({ book, data, result: prepared }) => {
  const result = prepared as Prepared, { paidOutside: paid, paidAtOldTool: there, undecided = [] } = result
  const held = result.withheld.reduce((total, row) => total + row.remainingCents, 0), claimed = rivals(prepared), twice = pairs(prepared)
  return { target: { id: String(data.id), name: payoutName(book, paid ? { ...result, cents: paid.cents } : result) }, items: [
    ...paid ? ['Record a payment that already went out. No funds move.', `Paid: ${usd(paid.cents)} on ${day(paid.occurredAt)}, reference ${plain(paid.evidence)}`]
      : ['Stage a batch without submitting a payment.'],
    ...paid && !result.cents ? [] : [`${paid ? 'Owed here: ' : ''}${usd(result.cents)} for ${count(result.lines.filter(row => row.remainingCents > 0).length, 'commission')}` +
      `${paid ? ', also what was still in its waiting time or under the smallest payout' : ''}`],
    ...there ? [`Balance left at the old tool: ${usd(there.cents)} of this payment goes to it, ${usd(there.stillOpenCents)} stays open there`] : [],
    ...paid && result.outstandingCents ? [`Still owed here after this payment: ${usd(result.outstandingCents)}`] : [],
    `Earned and payable up to ${day(result.cutoff)}`,
    ...result.offsetCents ? [`Refunds already taken off: ${usd(result.offsetCents)}`] : [],
    ...result.withheld.length ? [`Not in this payout: ${usd(held)} in ${count(result.withheld.length, 'commission')}`] : [],
    ...undecided.length ? [`Look first: ${count(undecided.length, 'payment')} may belong to this partner and ${undecided.length === 1 ? 'is' : 'are'} not in this sum, because the credit is not settled`] : [],
    ...twice.items,
    ...claimed.items,
  ], ...listed([...undecided.map(row => `Credit not settled: sale ${plain(row.saleId)} from ${plain(row.customer)}, ${usd(row.cents)}, ${day(row.occurredAt)}. ${plain(row.reason)}`),
    ...claimed.lines, ...twice.lines, ...[...result.lines, ...result.withheld].map(row => rowWords(book, row))]) }
}

const outcomes: Record<string, string> = {
  settled: 'Paid', submitted: 'Sent, not confirmed yet', failed: 'Failed', returned: 'Sent back by the bank', unknown: 'Outcome not known',
}
function verified(payout: Parameters<Words>[0]['payout']) {
  if (!payout) throw Error('Missing verified payout statement')
  return payout
}
// The evidence version binds the yes to the batch and its transfers without copying private references into the request.
const receipt: Words = ({ book, data, payout }) => {
  const { item, evidence } = verified(payout), { batch, snapshot } = item, { settledCents } = progress(item)
  return { target: { id: batch.id, name: payoutName(book, batch) }, items: [
    'Record external payment evidence. No funds move.',
    `${outcomes[String(data.status)]}${data.cents ? `: ${usd(Number(data.cents))}` : ', no sum given'} on ${day(data.occurredAt)}`,
    ...data.feeCents === undefined ? [] : [`Transfer fee: ${usd(Number(data.feeCents))}`],
    `The whole payout is ${usd(batch.cents)}. Before this, ${settledCents ? usd(settledCents) : 'nothing'} is recorded as paid on it`,
    `Earned and payable up to ${day(batch.cutoff)}`,
    `Record ${plain(data.id)}`, amountMeans.payout, `Evidence version ${evidence}`,
  ], ...listed(snapshot.rows.filter(row => !row.hold).map(row => rowWords(book, row))) }
}
const inspect: Words = ({ book, payout }) => {
  const { item: { batch, snapshot }, evidence } = verified(payout)
  return { target: { id: batch.id, name: payoutName(book, batch) }, amount: { value: batch.cents / 100, currency: 'USD' }, items: [
    'Private inspection only. No delivery, payment approval, transfer or change to paid status.',
    `Covers ${count(new Set(snapshot.rows.filter(row => !row.hold).map(row => row.saleId)).size, 'sale')}, earned and payable up to ${day(batch.cutoff)}`,
    `Evidence version ${evidence}`] }
}

export const money: Record<string, Words> = {
  'commission.reconcile': post, 'payout.prepare': prepare, 'payout.record_receipts': receipt, 'payout.export': inspect,
}
