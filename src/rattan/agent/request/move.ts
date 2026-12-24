import type { Close } from '../../migration/close.ts'
import type { Rows } from '../../migration/rows.ts'
import { joinedHere } from '../../migration/since-cutover.ts'
import { recordedMove } from '../../migration/went-back.ts'
import type { Book, Data } from '../../model.ts'
import { count, day, listed, partnerName, plain, usd, type Words } from './words.ts'

type Funding = { partnerId: string; dueCents: number; owner: string }
type Named = { partnerId: string; partnerName: string }
type Owed = Named & { owedCents: number; leftThereCents: number }
type Since = { owed: Owed[]; onTheWay: (Named & { cents: number })[]; ended: Named[]; noContact: Named[] }
type Stage = Data & {
  id: string; manifest: { source: string; sourceAccount: string; cutoff: string }; close: Close | null
  rows?: Partial<Rows>; activation?: { plan: { funding: Funding[] } }
}

const stage = (book: Book, id: unknown) => recordedMove(book, id) as Stage
// A partner still in the old tool has its name in the loaded export only.
const named = (book: Book, { rows }: Stage, id: string) =>
  plain(rows?.partners?.find(row => row.id === id)?.name ?? partnerName(book, id))
const from = ({ manifest }: Stage) => `From ${plain(manifest.source)}, account ${plain(manifest.sourceAccount)}, up to ${day(manifest.cutoff)}`
const total = <K extends string>(rows: Record<K, number>[], key: K) => rows.reduce((cents, row) => cents + row[key], 0)

/** Who pays each partner what is owed at the switch. An old tool makes no payment to a partner it switched off, so that balance is the company's to settle. */
function shares(book: Book, move: Stage, funding: Funding[], live: boolean) {
  const ended = new Set(move.rows?.partners?.filter(row => row.endedAt).map(row => row.id)), owed = funding.filter(row => row.dueCents)
  const kind = (row: Funding) => row.owner === 'rattan' ? 'here' : ended.has(row.partnerId) ? 'ended' : 'there'
  const sum = (of: ReturnType<typeof kind>) => { const rows = owed.filter(row => kind(row) === of); return `${usd(total(rows, 'dueCents'))} to ${count(rows.length, 'partner')}` }
  // Only a balance whose partner is live here has a place for that payment.
  const byHand = `pay it by hand if the old tool does not${live ? ', and have that recorded here' : ''}`
  const payer = { here: 'to be paid from here', there: 'still paid by the old tool', ended: 'not paid from here. This partner has ended, so ' + byHand }
  return { items: [
    `To be paid from here: ${sum('here')}`, `Still paid by the old tool: ${sum('there')}`,
    ...owed.some(row => kind(row) === 'ended') ? [`Not paid from here, because the partner has ended, so ${byHand}: ${sum('ended')}`] : [],
  ], lines: funding.map(row => `${named(book, move, row.partnerId)}: ${row.dueCents ? `${usd(row.dueCents)}, ${payer[kind(row)]}` : 'nothing due'}`) }
}

const apply: Words = ({ book, data }) => {
  const move = stage(book, data.migrationId), balances = move.close?.balances ?? []
  return { target: { id: move.id }, items: [
    'Accept these records as compared with the old tool. Nothing goes live, nobody gains access and no money moves.', from(move),
    `${count(balances.length, 'partner')}, ${count(move.rows?.facts?.filter(fact => fact.kind === 'sale').length ?? 0, 'sale')}`,
    `Due to partners: ${usd(total(balances, 'dueCents'))}`, `Earned, still in its waiting time: ${usd(total(balances, 'pendingCents'))}`,
    `Already paid to partners: ${usd(total(balances, 'settledCents'))}`,
  ], ...listed(balances.map(row => `${named(book, move, row.partnerId)}: ${usd(row.dueCents)} due, ${usd(row.pendingCents)} still waiting, ${usd(row.settledCents)} already paid`)) }
}

const activate: Words = ({ book, data }) => {
  const move = stage(book, data.migrationId), funding = (Array.isArray(data.funding) ? data.funding : []) as Funding[]
  const { items, lines } = shares(book, move, funding, !!data.carry)
  return { target: { id: move.id }, items: [
    data.carry ? 'Make the moved partners, customers, links, codes and unpaid balances live. No payment or message.' : 'Record the cutover only.',
    from(move), 'Old tool stops at ' + day(data.cutoff), ...items], ...listed(lines) }
}

/** The old tool cannot pay a partner it has no account for. */
function stayHere(book: Book, move: Stage) {
  const names = joinedHere(book, move.rows).map(row => plain(row.name))
  return names.length ? [`Joined here, so the old tool does not know them and they stay here: ${names.join(', ')}`] : []
}

/** What the partners are owed on the day of the return. The sums agreed at the switch are long paid by then. */
function handedBack({ owed, onTheWay, ended, noContact }: Since, from: string, moved: string) {
  const some = <K extends string>(rows: (Named & Record<K, number>)[], key: K, words: string) =>
    rows.length ? [`${words}: ${usd(total(rows, key))} for ${count(new Set(rows.map(row => row.partnerId)).size, 'partner')}`] : []
  const names = (rows: Named[], words: string) => rows.length ? [`${words}: ${rows.map(row => plain(row.partnerName)).join(', ')}`] : []
  const left = owed.filter(row => row.leftThereCents), plus = owed.filter(row => row.owedCents > 0), minus = owed.filter(row => row.owedCents < 0)
  return { items: [
    ...some(plus, 'owedCents', `Owed up to ${from}, for the old tool to pay once the payments since ${moved} are entered there`),
    ...some(minus, 'owedCents', 'Paid too much because of a later refund, to come off the next payment there'),
    ...plus.length && minus.length ? [`Both together: ${usd(total(owed, 'owedCents'))}`] : [],
    ...some(onTheWay, 'cents', 'Part of that is already on its way and nobody has recorded whether it arrived. The old tool must not pay it as well, unless the bank shows it came back'),
    ...some(left, 'leftThereCents', 'Never moved here and not recorded as paid. If you did pay it by hand, have that recorded before you say yes'),
    ...names(ended, 'Left the programme, so they must not become active again in the old tool'),
    ...names(noContact, 'Asked for no mail, so turn off mail to them in the old tool before it is on again'),
  ], lines: owed.map(row => `${plain(row.partnerName)}: ${[
    ...row.owedCents || !row.leftThereCents ? [usd(row.owedCents)] : [], ...row.leftThereCents ? [usd(row.leftThereCents) + ' never moved here'] : []].join(', ')}`) }
}

const rollback: Words = ({ book, data, result }) => {
  const move = stage(book, data.migrationId), since = day(data.rollbackCutoff)
  const { sinceCutover } = result as { sinceCutover?: Since }
  const { items, lines } = sinceCutover ? handedBack(sinceCutover, since, day(move.manifest.cutoff)) : shares(book, move, move.activation?.plan.funding ?? [], false)
  return { target: { id: move.id }, items: [
    'Go back to the old tool. Moved links and codes stop earning here and payouts stop for the moved partners. This account cannot be moved in again. No payment or message.',
    'From ' + since, ...stayHere(book, move), ...sinceCutover ? [] : [`Agreed at the switch on ${day(move.manifest.cutoff)}:`], ...items], ...listed(lines) }
}

export const moves: Record<string, Words> = { 'migration.apply': apply, 'migration.activate': activate, 'migration.rollback': rollback }
