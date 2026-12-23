import { isCompany, requireCompany } from '../access.ts'
import type { Book, Context, Data, Partner, Terms } from '../model.ts'

/** A recorded choice not to be contacted covers the membership and that person's address under any other ID. */
export const noContact = (book: Book, partnerId: string, email?: string) =>
  book.extra['partner.no_contact']?.find(row => row.partnerId === partnerId || (email !== undefined && row.email === email))

/** An address on the computer Rattan runs on. Nobody else can open it. */
export const localAddress = (url: string) =>
  /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\]|(?:[a-z0-9-]+\.)+localhost)$/.test(new URL(url).hostname)

export type Role =Partner['contacts'][number]['role']

export interface Offer extends Data {
  id: string
  partnerId: string
  requestedPartnerId: string
  name: string
  email: string
  role: Role
  termsId: string
  ownerEmail: string
  actor: string
  at: string
}

export interface Invite extends Offer {
  kind: 'invite'
  expiresAt: string
  url: string
  resendOf?: string
  applicationId?: string
}

export interface Application extends Offer {
  kind: 'application'
  formId: string
  outcome: 'pending' | 'approved' | 'declined'
  identityEvidence?: string
  evidence: string
}

export interface Delivery extends Data {
  kind: 'delivery'
  inviteId: string
  status: 'sent' | 'failed' | 'unknown'
  evidence: string
  actor: string
  at: string
}

/** An offer the company took back. `expiresAt` is the day it would have been open until. */
export interface Withdrawal extends Data {
  kind: 'withdrawal'
  inviteId: string
  expiresAt: string
  actor: string
  at: string
  evidence: string
}

export interface Acceptance extends Data {
  kind: 'acceptance'
  source: 'invite' | 'application'
  sourceId: string
  partnerId: string
  ownerEmail: string
  termsId: string
  actor: string
  at: string
  evidence: string
}

interface Import extends Data {
  kind: 'import'
  partnerId: string
  partner: Partner
  ownerEmail: string
  acceptedBy?: string
  actor: string
  at: string
}

interface Access extends Data {
  kind: 'access'
  partnerId: string
  ownerEmail: string | null
  previous: { name: string; contacts: Partner['contacts']; ownerEmail: string | null }
  current: { name: string; contacts: Partner['contacts'] }
  actor: string
  at: string
  evidence: string
}

export interface End extends Data {
  kind: 'end'
  partnerId: string
  endedAt: string
  laterPayments?: 'earn' | 'none'
  saleIds?: string[]
  actor: string
  at: string
  evidence: string
}

/** A dated change of level under the agreement the partner already accepted. */
export interface TermsChange extends Data {
  kind: 'terms'
  partnerId: string
  previousTermsId: string
  termsId: string
  changedAt: string
  claimIds?: string[]
  actor: string
  at: string
  evidence: string
}

type Entry = Invite | Application | Delivery | Withdrawal | Acceptance | Import | Access | End | TermsChange

export function records(book: Book): Entry[] {
  return (book.extra.membership ?? []) as Entry[]
}

export function append(book: Book, entry: Entry): void {
  const entries = book.extra.membership ??= []
  entries.push(entry)
}

export function required(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required`)
  return value
}

export function optional(value: unknown, label: string): string | undefined {
  return value === undefined ? undefined : required(value, label)
}

export function email(value: unknown): string {
  const normalized = required(value, 'email').trim().toLowerCase()
  const [local, domain, extra] = normalized.split('@')
  if (extra !== undefined || !local || !domain || local.length > 64 || normalized.length > 254 ||
      !/^[a-z0-9!#$%&'*+\/=?^_`{|}~.-]+$/.test(local) || local.startsWith('.') ||
      local.endsWith('.') || local.includes('..') ||
      !domain.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    throw new Error('Invalid email')
  }
  return normalized
}

export function role(value: unknown): Role {
  if (value !== 'sales' && value !== 'finance') throw new Error('Invalid contact role')
  return value
}

export function authenticated(ctx: Context): string {
  if (!isCompany(ctx)) role(ctx.role)
  return email(ctx.actor)
}

export function companyActor(ctx: Context): string {
  requireCompany(ctx)
  return authenticated(ctx)
}

export function utc(value: unknown, label: string): string {
  const date = required(value, label)
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?Z$/.exec(date)
  const time = Date.parse(date)
  if (!match || !Number.isFinite(time) ||
      new Date(time).toISOString() !== `${match[1]}.${(match[2] ?? '').padEnd(3, '0')}Z`) {
    throw new Error(`${label} must be an ISO UTC date`)
  }
  return date
}

export function terms(book: Book, id: string): Terms {
  const version = book.terms.find(candidate => candidate.id === id)
  if (!version) throw new Error('Unknown terms version')
  return version
}

export function contact(partner: Partner, address: string): Partner['contacts'][number] | undefined {
  return partner.contacts.find(candidate => email(candidate.email) === address)
}

export function memberForEmail(book: Book, track: Terms['track'], address: string): Partner | undefined {
  const matches = book.partners.filter(partner =>
    contact(partner, address) && terms(book, partner.termsId).track === track)
  if (matches.length > 1) throw new Error('Conflicting memberships for this identity and track')
  return matches[0]
}

export function memberForOffer(book: Book, offer: Offer): Partner | undefined {
  const track = terms(book, offer.termsId).track
  const target = book.partners.find(partner => partner.id === offer.partnerId)
  const verified = memberForEmail(book, track, offer.email)
  if (target && (terms(book, target.termsId).track !== track || (verified && verified.id !== target.id))) {
    throw new Error('The identity or track conflicts with the requested membership')
  }
  return verified ?? target
}

export function currentApplications(book: Book): Application[] {
  const latest = new Map<string, Application>()
  for (const entry of records(book)) {
    if (entry.kind === 'application') latest.set(entry.id, entry)
  }
  return [...latest.values()]
}

export function acceptanceFor(book: Book, source: Acceptance['source'], id: string): Acceptance | undefined {
  return records(book).find((entry): entry is Acceptance =>
    entry.kind === 'acceptance' && entry.source === source && entry.sourceId === id)
}

export function ownerEmail(book: Book, id: string): string | null {
  for (const entry of records(book).slice().reverse()) {
    if ((entry.kind === 'access' || entry.kind === 'import' || entry.kind === 'acceptance') &&
        entry.partnerId === id) return entry.ownerEmail
  }
  return null
}
