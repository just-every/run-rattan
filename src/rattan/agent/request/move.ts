import type { Close } from '../../migration/close.ts'
import type { Rows } from '../../migration/rows.ts'
import type { Book, Data } from '../../model.ts'
import { count, day, listed, partnerName, plain, usd, type Words } from './words.ts'

type Funding = { partnerId: string; dueCents: number; owner: string }
type Stage = Data & {
  id: string; manifest: { source: string; sourceAccount: string; cutoff: string }; close: Close | null
  rows?: Partial<Rows>; activation?: { plan: { funding: Funding[] } }
}

function stage(book: Book, id: unknown): Stage {
  const found = book.extra.migration?.find(row => row.type === 'snapshot' && row.id === id) as Stage | undefined
  if (!found) throw new Error('unknown migrationId')
  return found
}
// A partner still in the old tool has its name in the loaded export only.
const named = (book: Book, { rows }: Stage, id: string) =>
  plain(rows?.partners?.find(row => row.id === id)?.name ?? partnerName(book, id))
const from = ({ manifest }: Stage) => `From ${plain(manifest.source)}, account ${plain(manifest.sourceAccount)}, up to ${day(manifest.cutoff)}`
const total = <K extends string>(rows: Record<K, number>[], key: K) => rows.reduce((cents, row) => cents + row[key], 0)

/** Who pays each partner what is owed at the switch. */
function shares(book: Book, move: Stage, funding: Funding[]) {
  const of = (owner: string) => funding.filter(row => row.owner === owner)
  return { items: [
    `To be paid from here: ${usd(total(of('rattan'), 'dueCents'))} to ${count(of('rattan').length, 'partner')}`,
    `Still paid by the old tool: ${usd(total(of('incumbent'), 'dueCents'))} to ${count(of('incumbent').length, 'partner')}`,
  ], lines: funding.map(row => `${named(book, move, row.partnerId)}: ${usd(row.dueCents)}, ${row.owner === 'rattan' ? 'to be paid from here' : 'still paid by the old tool'}`) }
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
  const { items, lines } = shares(book, move, funding)
  return { target: { id: move.id }, items: [
    data.carry ? 'Make the moved partners, customers, links, codes and unpaid balances live. No payment or message.' : 'Record the cutover only.',
    from(move), 'Old tool stops at ' + day(data.cutoff), ...items], ...listed(lines) }
}

const rollback: Words = ({ book, data }) => {
  const move = stage(book, data.migrationId), { items, lines } = shares(book, move, move.activation?.plan.funding ?? [])
  return { target: { id: move.id }, items: [
    'Go back to the old tool. Moved links and codes stop earning here and payouts stop for the moved partners. This account cannot be moved in again.',
    'From ' + day(data.rollbackCutoff), 'At the switch it was agreed:', ...items], ...listed(lines) }
}

export const moves: Record<string, Words> = { 'migration.apply': apply, 'migration.activate': activate, 'migration.rollback': rollback }
