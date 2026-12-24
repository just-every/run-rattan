import { isCompany } from '../access.ts'
import type { Book, Context, Data } from '../model.ts'

export function utc(value: unknown, endOfDay = false): string | undefined {
  if (typeof value !== 'string') return undefined
  const match = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?Z)?$/.exec(value)
  if (!match || match[0] !== value) return undefined
  const [, day, time = endOfDay ? '23:59:59' : '00:00:00', fraction = endOfDay && !match[2] ? '999' : '000'] = match
  const normalized = day + 'T' + time + '.' + fraction.padEnd(3, '0') + 'Z'
  const parsed = new Date(normalized)
  if (Number.isFinite(parsed.getTime()) && parsed.toISOString() === normalized) return normalized
}

export function nonblank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

export const maxPageSize = 100

export function pageBounds(input: Data) {
  const { limit = 50, offset = 0 } = input
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > maxPageSize ||
      typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0) throw Error('Supply a valid page.')
  return { limit, offset }
}

export function pageWindow(input: Data, now: string) {
  const { limit, offset } = pageBounds(input)
  const start = utc(input.start)
  const end = input.end === undefined ? now : utc(input.end, true)
  if (Object.keys(input).some(key => !['start', 'end', 'limit', 'offset'].includes(key)) ||
      !start || !end || start > end || start > now) {
    throw new Error('Supply a UTC start, optional end and a valid page.')
  }
  const cutoff = end < now ? end : now
  return { start, cutoff, limit, offset }
}

export function reportFilters(book: Book, input: Data, ctx: Context) {
  const email = nonblank(ctx.actor) ? ctx.actor.trim().toLowerCase() : ''
  const company = isCompany(ctx)
  if (!email || (!company && (ctx.role !== 'finance' || !nonblank(ctx.partnerId)
    || !book.partners.some(partner => partner.id === ctx.partnerId
      && partner.contacts.some(contact => contact.role === 'finance'
        && contact.email.trim().toLowerCase() === email))))) {
    throw new Error('Report access denied')
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid report filters')
  const known = ['partnerId', 'mode', 'start', 'end', 'outcomesThrough'], unknown = Object.keys(input).find(key => !known.includes(key))
  if (unknown !== undefined) throw new Error(`Invalid report filters. Unexpected ${JSON.stringify(unknown.slice(0, 40))}. The filters are ${known.join(', ')}`)

  const partnerId = Object.hasOwn(input, 'partnerId') ? input.partnerId : ctx.partnerId
  if ((partnerId !== undefined && !nonblank(partnerId)) || (!company && partnerId !== ctx.partnerId)) {
    throw new Error('Report access denied')
  }
  if (partnerId !== undefined && !book.partners.some(partner => partner.id === partnerId)) {
    throw new Error('Report access denied')
  }

  const mode = Object.hasOwn(input, 'mode') ? input.mode : 'live'
  if (mode !== 'live' && mode !== 'shadow' && mode !== 'test') throw new Error('Invalid report mode')
  const now = utc(ctx.now)
  const start = Object.hasOwn(input, 'start') ? utc(input.start) : null
  const end = Object.hasOwn(input, 'end') ? utc(input.end, true) : null
  if (!now || start === undefined || end === undefined || (start && end && start > end)) {
    throw new Error('Invalid report window')
  }
  const cutoff = end && end < now ? end : now
  if (start && start > cutoff) throw new Error('Report starts after its cutoff')

  const outcomesThrough = Object.hasOwn(input, 'outcomesThrough') ? utc(input.outcomesThrough, true) : null
  if (outcomesThrough === undefined || (outcomesThrough && (!start || !end || outcomesThrough < end))) {
    throw new Error('Invalid report cohort. Supply start, end and outcomesThrough on or after end.')
  }

  const window = (cutoff: string) => ({
    cutoff,
    asOf: (value: unknown) => {
      const at = utc(value)
      return at !== undefined && at <= cutoff
    },
    inPeriod: (value: unknown) => {
      const at = utc(value)
      return at !== undefined && at <= cutoff && (!start || at >= start)
    },
  })
  return {
    partnerId: partnerId ?? null, mode, start, end, ...window(cutoff),
    partner: (id: string) => partnerId === undefined || partnerId === id,
    // Cohort reads return references only, including the accompanying activity rows.
    includeNotes: partnerId === undefined && !outcomesThrough,
    outcomes: outcomesThrough && { ...window(outcomesThrough < now ? outcomesThrough : now), outcomesThrough },
  }
}

export type Filters = ReturnType<typeof reportFilters>

export function sum(rows: Iterable<number>): number {
  let total = 0
  for (const cents of rows) {
    total += cents
    if (!Number.isSafeInteger(total)) throw new Error('Report amount exceeds the safe integer range')
  }
  return total
}
