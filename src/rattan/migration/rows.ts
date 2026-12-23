import { named, shownNames } from '../../modules/agent-door/schema-words.ts'
import { precedences, type Claim, type Data, type Fact, type Partner, type Receipt, type Terms } from '../model.ts'

export const sources = ['rewardful', 'firstpromoter', 'partnerstack', 'custom'] as const
export type Source = typeof sources[number]
type Row = { sourceId: string; id: string; evidence: string }

export type ImportedClaim = Row & Claim & { status: 'pending' | 'approved' }
export type ImportedFact = Row & Fact & {
  claimId: string
  kind: 'sale' | 'refund'
  saleType?: 'first' | 'renewal'
  originalSaleId?: string
}
export type Entry = Row & {
  partnerId: string
  factId?: string
  adjustsEntryId?: string
  status: 'due' | 'pending' | 'provider-held'
  occurredAt: string
  cents: number
}
export type Settlement = Row & {
  entryId: string
  status: Receipt['status']
  occurredAt: string
  cents: number
}
export type Route = Row & {
  kind: 'company-link' | 'checkout-code' | 'vendor-link'
  key: string
  partnerId: string
  termsId: string
  target: string
  disposition: 'transfer' | 'retain'
  reason?: 'vendor-hosted' | 'expired-credentials' | 'owner-retained'
}
/** The partner moved from one level of the agreement to another before the cutoff. */
export type Level = Row & { partnerId: string; previousTermsId: string; termsId: string; changedAt: string }
export interface Rows {
  terms: (Row & Terms)[]
  // noContact keeps the evidence that a partner asked not to be contacted.
  // email is kept for that partner alone, so the same person is not invited under another ID.
  partners: (Row & Partner & { noContact?: string; email?: string })[]
  claims: ImportedClaim[]
  facts: ImportedFact[]
  entries: Entry[]
  settlements: Settlement[]
  routes: Route[]
  // Absent in a snapshot saved before levels could move.
  levels?: Level[]
}
export type Table = keyof Rows
export const tables: Table[] = ['terms', 'partners', 'claims', 'facts', 'entries', 'settlements', 'routes', 'levels']
export type Issue = { table: Table; row?: number; sourceId?: string; reason: string }
const limit = 10_000
const owns = Object.hasOwn

export function object(value: unknown, name: string): Data {
  if (typeof value !== 'object' || value === null || Array.isArray(value) ||
      ![null, Object.prototype].includes(Object.getPrototypeOf(value))) throw new Error(`invalid ${name}`)
  return value as Data
}
/** Name a field this record does not take, without repeating a value. */
export function onlyFields(row: Data, allowed: readonly string[], name: string): void {
  const extra = Object.keys(row).filter(key => !allowed.includes(key))
  if (extra.length) throw new Error(`${name} does not take ${named(shownNames(extra))}. It takes ${allowed.join(', ')}`)
}
export function list(value: unknown, name: string): unknown[] {
  if (!Array.isArray(value) || value.length > limit) throw new Error(`invalid ${name} (maximum ${limit} rows)`)
  return value
}
export function string(value: unknown, name: string, max = 512): string {
  if (typeof value !== 'string' || !value.trim() || value.trim() !== value ||
      value.length > max || /[\u0000-\u001f\u007f]/u.test(value)) throw new Error(`invalid ${name}: ${value === undefined || value === '' ? 'it is missing' : `use one line of text of up to ${max} characters`}`)
  return value
}
export function oneOf<T extends string>(value: unknown, name: string, values: readonly T[]): T {
  if (typeof value !== 'string' || !values.includes(value as T)) throw new Error(`invalid ${name}: use ${values.join(', ')}`)
  return value as T
}
export function integer(value: unknown, name: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const n = typeof value === 'string' && /^-?(0|[1-9][0-9]*)$/.test(value) ? Number(value) : value
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < min || n > max) throw new Error(`invalid ${name}: use a whole number${min === Number.MIN_SAFE_INTEGER ? '' : ` from ${min}`}${max === Number.MAX_SAFE_INTEGER ? '' : ` to ${max}`}`)
  return n === 0 ? 0 : n
}
export function add(a: number, b: number): number {
  return integer(a + b, 'total cents', Number.MIN_SAFE_INTEGER)
}
export function date(value: unknown, name: string): string {
  const s = string(value, name)
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(s)) throw new Error(`invalid ${name}: use UTC such as 2026-05-31T23:59:59Z`)
  const ms = Date.parse(s)
  const normalized = s.replace(/(?:\.(\d{1,3}))?Z$/, (_, fraction: string | undefined) => `.${(fraction ?? '').padEnd(3, '0')}Z`)
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== normalized) throw new Error(`invalid ${name}: use UTC such as 2026-05-31T23:59:59Z`)
  return normalized
}
const referralParameters = new Set(['affiliate', 'code', 'fp_ref', 'fpr', 'partner', 'promoter', 'ref', 'referral', 'via'])

function routeUrl(value: unknown, name: string, allowReferralQuery: boolean): string {
  const raw = string(value, name, 2048)
  if (!/^https:\/\//i.test(raw) || /[\\#@\s]/u.test(raw)) throw new Error(`invalid ${name}: use an https:// address`)
  try {
    const parsed = new URL(raw)
    if (raw.includes('?')) {
      if (!allowReferralQuery) throw new Error('query')
      const seen = new Set<string>()
      parsed.searchParams.forEach((code, key) => {
        if (!referralParameters.has(key) || seen.has(key) || !/^[a-zA-Z0-9_-]{1,160}$/.test(code)) {
          throw new Error('unsupported referral query')
        }
        seen.add(key)
      })
      if (!seen.size) throw new Error('empty referral query')
      parsed.searchParams.sort()
    }
    return parsed.href
  } catch {
    throw new Error(`invalid ${name}: ${allowReferralQuery ? 'use the https:// link with only its referral code as query' : 'use an https:// page without query or fragment'}`)
  }
}
export function url(value: unknown, name: string): string { return routeUrl(value, name, false) }
export function routeKey(value: unknown, kind: Route['kind']): string {
  return kind === 'checkout-code' ? string(value, 'key') : routeUrl(value, 'key', true)
}

class Fields {
  columns: Data
  names: Data
  allowSameName: boolean
  used = new Set<string>()

  constructor(columns: Data, names: Data, allowSameName: boolean) {
    this.columns = columns
    this.names = names
    this.allowSameName = allowSameName
  }
  value(name: string): unknown {
    const column = owns(this.names, name) ? string(this.names[name], 'mapped column') : name
    this.used.add(column)
    return (this.allowSameName || owns(this.names, name)) && owns(this.columns, column) ? this.columns[column] : undefined
  }
  // A custom export is read only where mapping names the column, so say that rather than that the value is missing.
  needed(name: string): unknown {
    if (!this.allowSameName && !owns(this.names, name)) {
      throw new Error(`mapping does not name a column for ${name}. With source custom it names one for every field, sourceId included, also where both names are the same`)
    }
    return this.value(name)
  }
  text(name: string, max?: number): string { return string(this.needed(name), name, max) }
  optional(name: string): string | undefined {
    const value = this.value(name)
    return value === undefined || value === '' ? undefined : string(value, name)
  }
  date(name: string): string { return date(this.needed(name), name) }
  int(name: string, min?: number, max?: number): number { return integer(this.needed(name), name, min, max) }
  choice<T extends string>(name: string, values: readonly T[]): T { return oneOf(this.needed(name), name, values) }
}

function common(f: Fields): Row {
  return { sourceId: f.text('sourceId'), id: f.text('id'), evidence: f.text('evidence') }
}
function parseTerms(f: Fields): Rows['terms'][number] {
  const rateBps = f.int('rateBps', 0, 10_000)
  const bounty = f.int('bounty')
  if (rateBps && bounty) throw new Error('mixed percentage and bounty terms')
  return {
    ...common(f), programme: f.text('programme'), track: f.choice('track', ['agency', 'affiliate']),
    offering: f.text('offering'), effectiveAt: f.date('effectiveAt'), windowDays: f.int('windowDays'),
    holdDays: f.int('holdDays'), renewalDays: f.int('renewalDays'), rateBps, bounty,
    minimum: f.int('minimum'), disclosure: f.text('disclosure', 4000),
    precedence: f.choice('precedence', precedences),
    bountyRefund: f.choice('bountyRefund', ['full', 'prorate']),
  }
}
function address(value: unknown): string {
  const email = string(value, 'email (needed with noContact, so nobody invites this person under another ID)', 320).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new Error('invalid email: use the address the old tool holds')
  return email
}
function parsePartner(f: Fields): Rows['partners'][number] {
  const endedAt = f.optional('endedAt')
  const noContact = f.optional('noContact')
  return {
    ...common(f), name: f.text('name'), termsId: f.text('termsId'),
    acceptedAt: f.date('acceptedAt'), contacts: [],
    ...(endedAt === undefined ? {} : { endedAt: date(endedAt, 'endedAt') }),
    ...(noContact === undefined ? {} : { noContact, email: address(f.value('email')) }),
  }
}
function parseClaim(f: Fields): ImportedClaim {
  return {
    ...common(f), partnerId: f.text('partnerId'), customer: f.text('customer'),
    offering: f.text('offering'), kind: f.choice('kind', ['introduction', 'code', 'link', 'registration']),
    occurredAt: f.date('occurredAt'), actor: f.text('actor'), termsId: f.text('termsId'),
    status: f.choice('status', ['pending', 'approved']),
  }
}
function parseFact(f: Fields): ImportedFact {
  const row = common(f)
  f.choice('sourceMode', ['live'])
  const kind = f.choice('kind', ['sale', 'refund'])
  const saleId = f.text('saleId')
  if ((kind === 'sale') !== (saleId === row.id)) throw new Error('sale and fact IDs do not agree')
  const saleType = kind === 'sale' ? f.choice('saleType', ['first', 'renewal']) : undefined
  const originalSaleId = f.optional('originalSaleId')
  if ((saleType === 'renewal') !== (originalSaleId !== undefined)) throw new Error('invalid originalSaleId: a renewal needs originalSaleId and other rows leave it out')
  return {
    ...row, kind, saleId, customer: f.text('customer'), offering: f.text('offering'),
    claimId: f.text('claimId'), occurredAt: f.date('occurredAt'), cents: f.int('cents', 1), mode: 'shadow',
    ...(saleType === undefined ? {} : { saleType }),
    ...(originalSaleId === undefined ? {} : { originalSaleId }),
  }
}
function parseEntry(f: Fields): Entry {
  const factId = f.optional('factId')
  const adjustsEntryId = f.optional('adjustsEntryId')
  const cents = f.int('cents', Number.MIN_SAFE_INTEGER)
  const status = f.choice('status', ['due', 'pending', 'provider-held'])
  if ((cents < 0) !== (adjustsEntryId !== undefined)) throw new Error('invalid adjustment reference: negative cents need adjustsEntryId and other entries leave it out')
  if (cents < 0 && status === 'provider-held') throw new Error('an adjustment is due or pending, like the entry it adjusts')
  return {
    ...common(f), partnerId: f.text('partnerId'), status, cents, occurredAt: f.date('occurredAt'),
    ...(factId === undefined ? {} : { factId }), ...(adjustsEntryId === undefined ? {} : { adjustsEntryId }),
  }
}
function parseSettlement(f: Fields): Settlement {
  // Negative cents are a refund taken off this payment.
  const cents = f.int('cents', Number.MIN_SAFE_INTEGER)
  if (cents === 0) throw new Error('invalid cents: a payment is never 0')
  return {
    ...common(f), entryId: f.text('entryId'), occurredAt: f.date('occurredAt'),
    status: f.choice('status', ['submitted', 'settled', 'failed', 'unknown']), cents,
  }
}
function parseRoute(f: Fields): Route {
  const kind = f.choice('kind', ['company-link', 'checkout-code', 'vendor-link'])
  const disposition = f.choice('disposition', ['transfer', 'retain'])
  const reason = disposition === 'retain' ? f.choice('reason', ['vendor-hosted', 'expired-credentials', 'owner-retained']) : undefined
  if (kind === 'vendor-link' && reason !== 'vendor-hosted') throw new Error('vendor-hosted routes must be retained')
  if (kind !== 'vendor-link' && reason === 'vendor-hosted') throw new Error('invalid vendor-hosted classification')
  return {
    ...common(f), kind, disposition, partnerId: f.text('partnerId'), termsId: f.text('termsId'),
    key: routeKey(f.value('key'), kind),
    target: url(f.value('target'), 'target'), ...(reason === undefined ? {} : { reason }),
  }
}

function parseLevel(f: Fields): Level {
  return {
    ...common(f), partnerId: f.text('partnerId'), previousTermsId: f.text('previousTermsId'),
    termsId: f.text('termsId'), changedAt: f.date('changedAt'),
  }
}

// Profiles describe prepared exports. The ID column identifies the original row.
// The canonical ID and foreign keys come from the exporter's evidenced crosswalk.
const profile: Record<Exclude<Source, 'custom'>, Record<Table, string>> = {
  rewardful: {
    terms: 'campaign_version_id', partners: 'affiliate_id', claims: 'referral_id',
    facts: 'payment_event_id', entries: 'commission_id', settlements: 'payout_allocation_id', routes: 'route_id', levels: 'level_change_id',
  },
  firstpromoter: {
    terms: 'campaign_version_id', partners: 'promoter_id', claims: 'referral_id',
    facts: 'payment_event_id', entries: 'reward_id', settlements: 'payout_allocation_id', routes: 'route_id', levels: 'level_change_id',
  },
  partnerstack: {
    terms: 'offer_version_key', partners: 'partner_key', claims: 'customer_credit_key',
    facts: 'transaction_event_key', entries: 'commission_key', settlements: 'payout_allocation_key', routes: 'route_key', levels: 'level_change_key',
  },
}

function csv(input: string): Data[] {
  if (input.length > 2_000_000) throw new Error('CSV too large')
  const records: string[][] = []
  let row: string[] = []
  let cell = ''
  let state: 'start' | 'plain' | 'quoted' | 'closed' = 'start'
  function field() {
    if (row.length >= 100) throw new Error('too many CSV columns')
    row.push(cell)
    cell = ''
    state = 'start'
  }
  function record() {
    field()
    if (records.length > limit) throw new Error('too many CSV records')
    records.push(row)
    row = []
  }
  const text = input.replace(/^\uFEFF/, '')
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (state === 'quoted') {
      if (char !== '"') cell += char
      else if (text[i + 1] === '"') { cell += '"'; i++ }
      else state = 'closed'
    } else if (char === ',') field()
    else if (char === '\r' || char === '\n') {
      if (char === '\r' && text[i + 1] === '\n') i++
      record()
    } else if (char === '"' && state === 'start') state = 'quoted'
    else {
      if (char === '"' || state === 'closed') throw new Error('invalid CSV quotes')
      cell += char
      state = 'plain'
    }
  }
  if (state === 'quoted') throw new Error('unclosed CSV quote')
  if (row.length || state !== 'start') record()
  const header = records.shift()?.map(name => string(name, 'CSV header'))
  if (!header?.length || new Set(header).size !== header.length) throw new Error('missing or duplicate CSV headers')
  return records.map(cells => {
    if (cells.length !== header.length) return { invalidCSVWidth: true }
    return Object.fromEntries(header.map((name, i) => [name, cells[i]]))
  })
}

function tableRows<T extends Row>(raw: Data, mapping: Data, source: Source, table: Table,
                                  parse: (fields: Fields) => T, issues: Issue[], dropped: Dropped): T[] {
  if (!owns(raw, table)) return []
  const names = {
    ...(source === 'custom' ? {} : { sourceId: profile[source][table] }),
    ...(owns(mapping, table) ? object(mapping[table], 'table mapping') : {}),
  }
  let records: unknown[]
  try {
    const data = raw[table]
    records = typeof data === 'string' ? csv(data) : list(data, table)
  } catch (error) {
    issues.push({ table, reason: (error as Error).message })
    return []
  }
  const ids = new Set<string>()
  const sourceIds = new Set<string>()
  const result: T[] = []
  const seen = new Set<string>()
  const read = new Set<string>()
  for (const [i, record] of records.entries()) {
    let sourceId: string | undefined
    try {
      const f = new Fields(object(record, 'row'), names, source !== 'custom')
      sourceId = f.text('sourceId')
      const row = parse(f)
      if (ids.has(row.id) || sourceIds.has(row.sourceId)) throw new Error('duplicate source or canonical ID')
      ids.add(row.id)
      sourceIds.add(row.sourceId)
      result.push(row)
      for (const column of Object.keys(f.columns)) seen.add(column)
      for (const column of f.used) read.add(column)
    } catch (error) {
      issues.push({ table, row: i + 1, sourceId, reason: (error as Error).message })
    }
  }
  // Kinds of rows differ: a refund has no saleType, and the column still counts.
  const unread = [...seen].filter(column => !read.has(column))
  if (unread.length) dropped[table] = shownNames(unread, 40)
  return result.sort((a, b) => a.sourceId < b.sourceId ? -1 : Number(a.sourceId !== b.sourceId))
}

/** Columns read by no field. The agent decides whether they matter. */
export type Dropped = Partial<Record<Table, ReturnType<typeof shownNames>>>

export function parseRows(input: Data, source: Source): { rows: Rows; issues: Issue[]; dropped: Dropped } {
  const raw = object(input.rows, 'rows')
  const mapping = input.mapping === undefined ? {} : object(input.mapping, 'mapping')
  if ([...Object.keys(raw), ...Object.keys(mapping)].some(key => !tables.includes(key as Table))) {
    throw new Error('unknown migration table')
  }
  const issues: Issue[] = []
  const dropped: Dropped = {}
  const rows: Rows = {
    terms: tableRows(raw, mapping, source, 'terms', parseTerms, issues, dropped),
    partners: tableRows(raw, mapping, source, 'partners', parsePartner, issues, dropped),
    claims: tableRows(raw, mapping, source, 'claims', parseClaim, issues, dropped),
    facts: tableRows(raw, mapping, source, 'facts', parseFact, issues, dropped),
    entries: tableRows(raw, mapping, source, 'entries', parseEntry, issues, dropped),
    settlements: tableRows(raw, mapping, source, 'settlements', parseSettlement, issues, dropped),
    routes: tableRows(raw, mapping, source, 'routes', parseRoute, issues, dropped),
    ...(owns(raw, 'levels') ? { levels: tableRows(raw, mapping, source, 'levels', parseLevel, issues, dropped) } : {}),
  }
  return { rows, issues, dropped }
}

export function byId<T extends { id: string }>(rows: T[]): Map<string, T> {
  return new Map(rows.map(row => [row.id, row]))
}
