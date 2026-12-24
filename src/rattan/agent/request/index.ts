import type { ApprovalSummary } from '../../../modules/agent-door/index.ts'
import { commands } from '../../commands.ts'
import type { Book, Data, Line } from '../../model.ts'
import { effectOf } from './effect.ts'
import { money } from './money.ts'
import { moves } from './move.ts'
import { partners } from './partners.ts'
import { sales } from './sales.ts'
import { amountMeans, partnerName, plain, type Asked, type Tried, type Words } from './words.ts'

const words: Record<string, Words> = { ...money, ...sales, ...moves, ...partners }
// The payout evidence was verified while the call was classified. The run of an attempt fetches its plan again first.
const checkedElsewhere = new Set(['payout.record_receipts', 'payout.export', 'handoff.assign'])

function crm(title: string, data: Data): ApprovalSummary {
  const action = data.action ?? (data.externalRef ? 'link' : 'prepare')
  return { items: [title, action, data.expectedRef, data.externalRef].filter(Boolean).map(value => plain(value)), target: { id: String(data.claimId ?? '') } }
}
const subject = (data: Data) => String(data.id ?? data.caseId ?? data.migrationId ?? data.claimId ?? data.saleId ?? 'programme')

/** What a person has to see before a yes: the partners, the sums with their currency, the sales behind them and the day.
 * The request is all they see, never the records. */
export async function requestWords(name: string, title: string, asked: Asked): Promise<ApprovalSummary> {
  // A call that cannot run is refused here, before a person is asked.
  return say(name, title, Object.hasOwn(words, name) && !checkedElsewhere.has(name) ? await attempt(name, asked) : { ...asked, after: asked.book, result: {} })
}

/** Run the command on a copy. */
async function attempt(name: string, asked: Asked): Promise<Tried> {
  const command = commands[name], after = structuredClone(asked.book)
  if (!command) throw Error('This call cannot be tried on a copy of the records')
  return { ...asked, after, result: (await command(after, structuredClone(asked.data), asked.ctx) ?? {}) as Data }
}

// What a call leaves alone. More of it can come in while the owner decides, and the yes still does the same.
const besides: Record<string, (result: Data) => Data> = {
  'payout.prepare': ({ undecided: _, ...result }) => ({ ...result, withheld: [] }),
  'commission.reconcile': result => {
    const posted = new Set((result.lines as Line[]).map(line => line.saleId))
    return { ...result, issues: (result.issues as { saleId: string }[]).filter(issue => posted.has(issue.saleId)) }
  },
}

// A posting keeps a copy of the rulings it read. The line names the partner, the claim and the sum, so a ruling that is entered
// while the request waits and says the same leaves the request alone.
function withoutRulings(before: Book, after: Book): Book {
  const { length } = before.extra.commission ?? [], { commission, ...extra } = after.extra
  return commission ? { ...after, extra: { ...extra, commission: commission.map((row, at) => at < length ? row : { ...row, decision: null, renewalDecision: null }) } } : after
}

/** What the call does to these records: what it saves, the words that say so, and the whole request a person reads. */
export async function outcome(name: string, title: string, asked: Asked) {
  const tried = await attempt(name, asked), about = say(name, title, { ...tried, result: besides[name]?.(tried.result) ?? tried.result })
  return { effect: effectOf(asked.book, name === 'commission.reconcile' ? withoutRulings(asked.book, tried.after) : tried.after), said: [about.target?.name ?? '', ...about.items ?? [], ...about.text?.split('\n') ?? []].filter(Boolean),
    words: say(name, title, tried) }
}

function say(name: string, title: string, tried: Tried): ApprovalSummary {
  const { book, data } = tried
  if (name === 'claim.link_crm') return crm(title, data)
  // Evidence is recorded as it was seen. Only a correction of it needs words of its own.
  if (Object.hasOwn(words, name) && !(name === 'tracking.observe' && data.reason === undefined)) return words[name](tried)
  return { target: { id: subject(data) }, items: [title, ...data.partnerId === undefined ? [] : [`Partner: ${partnerName(book, data.partnerId)}`],
    ...data.customer === undefined ? [] : [`Customer: ${plain(data.customer)}`]] }
}

/** Names, customers and amounts come from company records, so a partner's own request keeps its plain IDs. */
export function partnerRequestWords(name: string, title: string, data: Data, withAmount: boolean): ApprovalSummary {
  const about = name !== 'claim.record' ? [title]
    : ['Record referral evidence under existing terms. No new commitment or contact.', plain(data.status ?? data.kind), plain(data.id)]
  return { target: { id: String(data.claimId ?? subject(data)) }, items: [...about, ...withAmount ? [amountMeans.partner] : []] }
}
