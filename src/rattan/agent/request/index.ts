import type { ApprovalSummary } from '../../../modules/agent-door/index.ts'
import type { Data } from '../../model.ts'
import { money } from './money.ts'
import { moves } from './move.ts'
import { partners } from './partners.ts'
import { sales } from './sales.ts'
import { partnerName, plain, type Asked, type Words } from './words.ts'

const words: Record<string, Words> = { ...money, ...sales, ...moves, ...partners }

function crm(title: string, data: Data): ApprovalSummary {
  const action = data.action ?? (data.externalRef ? 'link' : 'prepare')
  return { items: [title, action, data.expectedRef, data.externalRef].filter(Boolean).map(value => plain(value)), target: { id: String(data.claimId ?? '') } }
}
const subject = (data: Data) => String(data.id ?? data.caseId ?? data.migrationId ?? data.claimId ?? data.saleId ?? 'programme')

/** What a person has to see before a yes: the partners, the sums with their currency, the sales behind them and the day.
 * The request is all they see, never the records. */
export function requestWords(name: string, title: string, asked: Asked): ApprovalSummary | Promise<ApprovalSummary> {
  const { book, data } = asked
  if (name === 'claim.link_crm') return crm(title, data)
  if (Object.hasOwn(words, name)) return words[name](asked)
  return { target: { id: subject(data) }, items: [title, ...data.partnerId === undefined ? [] : [`Partner: ${partnerName(book, data.partnerId)}`],
    ...data.customer === undefined ? [] : [`Customer: ${plain(data.customer)}`]] }
}

/** Names, customers and amounts come from company records, so a partner's own request keeps its plain IDs. */
export function partnerRequestWords(name: string, title: string, data: Data): ApprovalSummary {
  const target = { id: String(data.claimId ?? subject(data)) }
  return name !== 'claim.record' ? { target, items: [title] } : { target, items: [
    'Record referral evidence under existing terms. No new commitment or contact.', plain(data.status ?? data.kind), plain(data.id)] }
}
