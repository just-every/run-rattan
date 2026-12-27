import { requireCompany } from '../access.ts'
import type { Book, Context, Data } from '../model.ts'
import { date, httpsUrl, identifier, millis, optionalId, text } from './validation.ts'

type Settings = {
  kind: 'settings'
  version: string
  brandName: string
  logoUrl?: string
  disputeEmail: string
  statementSharing: 'summary' | 'detail'
}

type Material = {
  id: string
  version: string
  title: string
  source: string
  partnerId?: string
  termsId?: string
  expiresAt?: string
} & (
  | { kind: 'asset'; url: string }
  | { kind: 'product_fact'; text: string; supported: boolean }
  | { kind: 'disclosure'; text: string }
)

type Content = Settings | Material
type Publication = Content & { publishedAt: string; publishedBy: string }

function content(record: Data): Content {
  const { kind } = record
  const version = identifier(record.version, 'version')

  if (kind === 'settings') {
    const brandName = text(record.brandName, 'brandName')
    const logoUrl = record.logoUrl === undefined ? undefined : httpsUrl(record.logoUrl, 'logoUrl')
    const disputeEmail = text(record.disputeEmail, 'disputeEmail')
    const statementSharing = record.statementSharing
    if (!/^[^\s@<>,;]+@[^\s@<>,;]+$/u.test(disputeEmail)) throw new Error('Invalid disputeEmail')
    if (statementSharing !== 'summary' && statementSharing !== 'detail') {
      throw new Error('Invalid statementSharing')
    }
    return { kind, version, brandName, ...(logoUrl === undefined ? {} : { logoUrl }),
      disputeEmail, statementSharing }
  }

  if (kind !== 'asset' && kind !== 'product_fact' && kind !== 'disclosure') {
    throw new Error('Invalid publication kind')
  }
  const partnerId = optionalId(record.partnerId, 'partnerId')
  const termsId = optionalId(record.termsId, 'termsId')
  const expiresAt = record.expiresAt === undefined ? undefined : date(record.expiresAt, 'expiresAt')
  const fields = {
    id: identifier(record.id, 'id'),
    version,
    title: text(record.title, 'title'),
    source: text(record.source, 'source'),
    ...(partnerId === undefined ? {} : { partnerId }),
    ...(termsId === undefined ? {} : { termsId }),
    ...(expiresAt === undefined ? {} : { expiresAt }),
  }
  if (kind === 'asset') return { kind, ...fields, url: httpsUrl(record.url, 'url') }

  const body = text(record.text, 'text')
  if (kind === 'disclosure') return { kind, ...fields, text: body }

  if (typeof record.supported !== 'boolean') throw new Error('Invalid supported')
  return { kind, ...fields, text: body, supported: record.supported }
}

function publication(record: Data): Publication {
  return {
    ...content(record),
    publishedAt: date(record.publishedAt, 'publishedAt'),
    publishedBy: text(record.publishedBy, 'publishedBy'),
  }
}

function key(item: Content): string {
  return item.kind === 'settings' ? item.kind : `${item.kind}:${item.id}`
}

function sameContent(prior: Publication, proposal: Content): boolean {
  const fields: Data = content(prior)
  return Object.keys(fields).length === Object.keys(proposal).length &&
    Object.entries(proposal).every(([field, value]) => fields[field] === value)
}

function issues(item: Material, now: number): ('expired' | 'unsupported')[] {
  const flags: ('expired' | 'unsupported')[] = []
  if (item.expiresAt !== undefined && millis(item.expiresAt) <= now) flags.push('expired')
  if (item.kind === 'product_fact' && !item.supported) flags.push('unsupported')
  return flags
}

export function preparePublication(book: Book, input: Data, ctx: Context, publish: boolean): object {
  requireCompany(ctx)
  const { expectedVersion: requestedVersion, ...fields } = input
  const proposal = content(fields)
  const expectedVersion = optionalId(requestedVersion, 'expectedVersion')
  if (Object.keys(fields).some(field => !Object.hasOwn(proposal, field))) {
    throw new Error('Unexpected publication field')
  }

  const history = (book.extra.portal ?? []).map(publication).filter(item => key(item) === key(proposal))
  const current = history.at(-1)
  const prior = history.find(item => item.version === proposal.version)
  const now = date(ctx.now, 'now')

  if (prior) {
    if (!sameContent(prior, proposal)) throw new Error('Publication version already used')
    return { ...prior, action: 'replay', currentVersion: current?.version,
      ...(prior.kind === 'settings' ? {} : { issues: issues(prior, millis(now)) }) }
  }

  if (current?.version !== expectedVersion) {
    throw new Error(`Publication changed (current version ${JSON.stringify(current?.version ?? null)})`)
  }
  if (proposal.kind !== 'settings') {
    if (proposal.partnerId !== undefined && !book.partners.some(partner => partner.id === proposal.partnerId)) {
      throw new Error('Unknown material partner')
    }
    if (proposal.termsId !== undefined && !book.terms.some(terms => terms.id === proposal.termsId)) {
      throw new Error('Unknown material terms')
    }
  }

  const result = {
    ...proposal,
    action: current ? 'replace' : 'publish',
    currentVersion: current?.version ?? null,
    ...(proposal.kind === 'settings' ? {} : { issues: issues(proposal, millis(now)) }),
  }
  if (!publish) return result

  const entry: Publication = { ...proposal, publishedAt: now, publishedBy: text(ctx.actor, 'actor') }
  const entries = book.extra.portal ??= []
  entries.push(entry)
  return { ...result, publishedAt: entry.publishedAt, publishedBy: entry.publishedBy,
    currentVersion: entry.version }
}

function currentPublications(book: Book, now: number) {
  if (!Number.isFinite(now)) throw new Error('Invalid kit date')
  const current = new Map<string, Publication>()
  const versions = new Map<string, Publication>()
  const problems = new Map<string, string>()
  for (const record of book.extra.portal ?? []) {
    const item = publication(record)
    const at = millis(item.publishedAt)
    if (at > now) continue
    const id = key(item)
    if (item.kind !== 'settings') {
      // Keep an editing error with its material so independent kits can still be checked.
      if (Object.keys(record).some(field => !Object.hasOwn(item, field))) {
        problems.set(id, 'Unexpected material field. Use expiresAt for a withdrawal.')
      }
      // A saved copy may repeat a row. Replaying it cannot undo a later withdrawal.
      const revision = JSON.stringify([id, item.version])
      const prior = versions.get(revision)
      if (prior) {
        if (millis(prior.publishedAt) !== at || !sameContent(prior, content(item))) {
          problems.set(id, 'Material version reused with a different date or content')
        }
        continue
      }
      versions.set(revision, item)

      // Use the latest dated revision, breaking ties by original record order.
      // Check expiry only after selection so an older version cannot take its place.
      const latest = current.get(id)
      if (latest && millis(latest.publishedAt) > at) continue
    }
    current.set(id, item)
  }
  return { current, problems }
}

export function kit(book: Book, partnerId: string, termsId: string, active: boolean, now: number) {
  let settings: Settings | undefined
  const materials = []
  const { current, problems } = currentPublications(book, now)
  for (const item of current.values()) {
    if (item.kind === 'settings') {
      settings = item
      continue
    }
    if (!active || (item.partnerId !== undefined && item.partnerId !== partnerId) ||
        (item.termsId !== undefined && item.termsId !== termsId)) continue

    const problem = problems.get(key(item))
    if (problem) throw new Error(problem)
    const flags = issues(item, now)
    const fields = { id: item.id, kind: item.kind, version: item.version, title: item.title,
      source: item.source, publishedAt: item.publishedAt, expiresAt: item.expiresAt ?? null, issues: flags }
    if (item.kind === 'asset') {
      materials.push({ ...fields, url: flags.length === 0 ? item.url : null })
    } else {
      materials.push({ ...fields, text: flags.length === 0 ? item.text : null })
    }
  }

  return {
    materials,
    brand: settings ? { name: settings.brandName, logoUrl: settings.logoUrl ?? null } : null,
    dispute: settings ? { email: settings.disputeEmail } : null,
    statementSharing: settings?.statementSharing ?? 'summary',
  }
}
