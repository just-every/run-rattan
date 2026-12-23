import { commands } from '../../commands.ts'
import { namedSales } from '../../many-sales.ts'
import type { Book, Data, Fact } from '../../model.ts'
import { byMode, count, day, listed, modeNote, partnerName, plain, saleWords, sum, usd, type Asked, type Words } from './words.ts'

const holder = (book: Book, claimId: unknown) => {
  const claim = book.claims.find(row => row.id === claimId)
  return claim ? partnerName(book, claim.partnerId) : 'nobody'
}

/** Run the command on a copy, so the person reads the outcome their yes gives and never a call that cannot run. */
async function outcomes({ book, data, ctx }: Asked, name: string) {
  const after = structuredClone(book)
  const result = await commands[name](after, data, ctx) as Data
  const many = namedSales(data)
  const rows = many ? result.sales as Data[] : [result]
  const refused = many ? result.refused as { saleId: string; reason: string }[] : []
  return { after, ids: many ?? [String(data.saleId)], rows: new Map(rows.map(row => [row.saleId, row])),
    refused: new Map(refused.map(row => [row.saleId, row.reason])) }
}

function saleList(book: Book, ids: string[], refused: Map<string, string>, outcome: (id: string) => string) {
  const recorded = new Map(book.facts.filter(fact => fact.kind === 'sale').map(fact => [fact.id, fact]))
  const known = ids.flatMap(id => recorded.get(id) ?? [])
  return {
    totals: known.length ? byMode(known, sales => `${count(sales.length, 'sale')}, ${usd(sum(sales))} in all`) : ['No recorded sale'],
    ...listed(ids.map(id => {
      const sale = recorded.get(id), reason = refused.get(id)
      if (!sale) return `${plain(id)}: no payment is recorded under this ID, so nothing is credited for it`
      return saleWords(sale) + (reason === undefined ? outcome(id) : `, left out: ${plain(reason)}`)
    })),
  }
}

const resolve: Words = async asked => {
  const { book, data } = asked, { ids, rows, refused } = await outcomes(asked, 'claim.resolve')
  const before = new Map(book.decisions.map(row => [row.saleId, holder(book, row.claimId)]))
  const { totals, ...list } = saleList(book, ids, refused, id => {
    const now = holder(book, rows.get(id)?.claimId), until = before.get(id)
    return `, credit to ${now}` + (until !== undefined && until !== now ? `, until now to ${until}` : '')
  })
  const act = !Object.hasOwn(data, 'claimId') ? 'Resolve referral credit under existing terms. No commission is posted yet.'
    : data.claimId === null ? 'Correct the credit for this sale. No partner earns from it.' : 'Correct which partner earns credit for this sale.'
  return { ...data.saleIds ? {} : { target: { id: String(data.saleId) } }, items: [act, ...totals], ...list }
}

const inspect: Words = async asked => {
  const { book, data } = asked, { after, ids, rows, refused } = await outcomes(asked, 'tracking.inspect')
  const { totals, ...list } = saleList(book, ids, refused, id => {
    const { status, claimId, reason } = rows.get(id) ?? {}
    return status === 'attributed' ? `, referred by ${holder(after, claimId)}`
      : `, no partner found: ${plain(reason).replaceAll('-', ' ')}`
  })
  return { ...data.saleIds ? {} : { target: { id: String(data.saleId) } }, items: [
    'Match sales to their recorded checkouts and record who referred them. No credit or reward is posted.', ...totals], ...list }
}

const facts: Record<Fact['kind'], [string, string]> = {
  sale: ['Sale', 'sale'], refund: ['Refund', 'refund'], dispute: ['Disputed payment', 'disputed payment'],
  won: ['Dispute won', 'dispute won'], lost: ['Dispute lost', 'dispute lost'],
}
const reconcile: Words = async ({ book, data, ctx }) => {
  const after = structuredClone(book)
  await commands['source.reconcile'](after, data, ctx)
  const known = new Map(book.facts.map(fact => [fact.id, fact]))
  const sent = (data.facts ?? []) as Fact[], references = (data.references ?? []) as Data[]
  const corrections = (data.corrections ?? []) as { id: string; cents: number; reason: string }[]
  const corrected = corrections.map(({ id, cents, reason }) => {
    const fact = known.get(id)
    return `${cents ? 'Correct' : 'Withdraw'} ${plain(id)}${fact ? ` from ${plain(fact.customer)}, ${usd(fact.cents)}` : ''} to ${usd(cents)}. Reason: ${plain(reason)}`
  })
  const recorded = sent.map(fact => `${facts[fact.kind][0]} ${plain(fact.id)}: ${usd(fact.cents)}, ${plain(fact.customer)}, ` +
    `${plain(fact.offering)}, ${day(fact.occurredAt)}${fact.kind === 'sale' ? '' : `, on sale ${plain(fact.saleId)}`}${modeNote(fact.mode)}` +
    (known.has(fact.id) ? ', already recorded' : ''))
  return { target: { id: plain(data.sourceId ?? 'billing') }, items: [
    'Record what billing already shows. No charge or refund is issued.',
    ...(Object.keys(facts) as Fact['kind'][]).flatMap(kind => byMode(sent.filter(fact => fact.kind === kind), rows =>
      `${count(rows.length, facts[kind][1], kind === 'won' || kind === 'lost' ? facts[kind][1] : undefined)}, ${usd(sum(rows))} in all`)),
    ...corrections.length ? [`Correct or withdraw recorded amounts: ${corrections.length}`] : [],
    ...references.length ? [`Link ${count(references.length, 'reference')} from the CRM or from settlements`] : [],
  ], ...listed([...corrected, ...recorded]) }
}

/** An introduction and what is known about it. */
const claim: Words = ({ book, data }) => {
  const known = book.claims.find(row => row.id === data.claimId), customer = known?.customer ?? data.customer
  const partnerId = known?.partnerId ?? data.partnerId
  return { target: { id: String(data.claimId ?? data.id) }, items: [
    'Record referral evidence under existing terms. No new commitment or contact.',
    ...partnerId === undefined ? [] : [`Partner: ${partnerName(book, partnerId)}`],
    ...customer === undefined ? [] : [`Customer: ${plain(customer)}`],
    ...known ? [`Introduced on ${day(known.occurredAt)} for ${plain(known.offering)}`]
      : data.occurredAt === undefined ? [] : [`Introduced on ${day(data.occurredAt)} for ${plain(data.offering)}`],
    plain(data.status ?? data.kind), plain(data.id),
    ...data.exclusion ? ['Exclude from credit: ' + plain(data.exclusion)] : [],
    ...data.reinstates ? ['Withdraw the exclusion ' + plain(data.reinstates)] : []] }
}

export const sales: Record<string, Words> = {
  'claim.record': claim, 'claim.resolve': resolve, 'tracking.inspect': inspect, 'source.reconcile': reconcile,
}
