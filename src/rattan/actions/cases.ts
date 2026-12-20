import { requireCompany } from '../access.ts'
import type { Book, Context, Data } from '../model.ts'
import { maxPageSize } from '../report/filters.ts'
import { handoffReference } from '../revision.ts'
import { cases, lastAttempt, prepared, preparedState, type ActionCase } from './index.ts'
import { readPlan } from './sources.ts'
import { inputFields, sameRecord, utc } from './validation.ts'

// The original preparing actor owns the case. Neither a later preparation
// nor a contribution transfers it. Keep page membership independent of time.
export function casePage(book: Book, input: Data, ctx: Context) {
  requireCompany(ctx)
  const { limit = 50, offset = 0 } = inputFields(input, ['limit', 'offset'])
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > maxPageSize ||
      typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0) throw Error('Invalid case page')
  const items = cases(book).filter(action => action.agent === ctx.actor)
  items.sort((a, b) => Number(lastAttempt(a)?.state === 'verified') - Number(lastAttempt(b)?.state === 'verified') ||
    prepared(a).plan.dueAt.localeCompare(prepared(b).plan.dueAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const next = offset + limit
  return { asOf: utc({ now: ctx.now }, 'now'), offset, limit, nextOffset: next < items.length ? next : null,
    items: items.slice(offset, next) }
}

async function summary(book: Book, action: ActionCase, now: string) {
  const { plan } = prepared(action)
  const planChanged = !sameRecord(plan, readPlan(book, action.id))
  const attempt = lastAttempt(action)
  const caseId = await handoffReference(action.id)
  const row = { caseId, dueAt: plan.dueAt, overdue: attempt?.state !== 'verified' && now >= plan.dueAt, planChanged }
  // A sync alone cannot prove completion. Even a replacement plan cannot
  // supersede the original reservation or grant permission to dispatch again.
  if (attempt?.state === 'verified') return { ...row, state: 'completed', nextTool: null }
  if (attempt && attempt.state !== 'absent') {
    return { ...row, state: 'verify_original', attemptId: await handoffReference(attempt.id),
      attemptState: attempt.state, nextTool: 'rattan.handoff.sync' }
  }
  if (planChanged) return { ...row, state: 'plan_changed', nextTool: 'rattan.handoff.prepare' }
  const { state, waiting } = preparedState(book, action, now)
  const nextTool = state === 'skipped' || state === 'blocked' ? null
    : waiting || state === 'needs_contact_check' ? 'rattan.handoff.sync' : 'rattan.handoff.prepare'
  return { ...row, state, waitingForContribution: waiting, nextTool }
}

export async function listCases(book: Book, input: Data, ctx: Context) {
  const { items, ...page } = casePage(book, input, ctx)
  return { ...page, cases: await Promise.all(items.map(action => summary(book, action, page.asOf))) }
}
