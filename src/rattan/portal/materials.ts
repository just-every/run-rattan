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

function publications(book: Book): Publication[] {
  return (book.extra.portal ?? []).map(record => ({
    ...content(record),
    publishedAt: date(record.publishedAt, 'publishedAt'),
    publishedBy: text(record.publishedBy, 'publishedBy'),
  }))
}

function key(item: Content): string {
  return item.kind === 'settings' ? item.kind : `${item.kind}:${item.id}`
}

function issues(item: Material, now: number): ('expired' | 'unsupported')[] {
  const flags: ('expired' | 'unsupported')[] = []
  if (item.expiresAt !== undefined && millis(item.expiresAt) <= now) flags.push('expired')
  if (item.kind === 'product_fact' && !item.supported) flags.push('unsupported')
  return flags
}

export function preparePublication(book: Book, input: Data, ctx: Context, publish: boolean): object {
  if (ctx.role !== 'owner') throw new Error('Owner access required')
  const { expectedVersion: requestedVersion, ...fields } = input
  const proposal = content(fields)
  const expectedVersion = optionalId(requestedVersion, 'expectedVersion')
  if (Object.keys(fields).some(field => !Object.hasOwn(proposal, field))) {
    throw new Error('Unexpected publication field')
  }

  const history = publications(book).filter(item => key(item) === key(proposal))
  const current = history.at(-1)
  const prior = history.find(item => item.version === proposal.version)
  const now = date(ctx.now, 'now')

  if (prior) {
    const priorContent: Data = content(prior)
    if (Object.keys(priorContent).length !== Object.keys(proposal).length ||
        Object.entries(proposal).some(([field, value]) => priorContent[field] !== value)) {
      throw new Error('Publication version already used')
    }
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

export function kit(book: Book, partnerId: string, termsId: string, active: boolean, now: number) {
  const current = new Map<string, Publication>()
  for (const item of publications(book)) {
    if (millis(item.publishedAt) <= now) current.set(key(item), item)
  }

  let settings: Settings | undefined
  const materials = []
  for (const item of current.values()) {
    if (item.kind === 'settings') {
      settings = item
      continue
    }
    if (!active || (item.partnerId !== undefined && item.partnerId !== partnerId) ||
        (item.termsId !== undefined && item.termsId !== termsId)) continue

    const flags = issues(item, now)
    const fields = { id: item.id, kind: item.kind, version: item.version, title: item.title,
      source: item.source, expiresAt: item.expiresAt ?? null, issues: flags }
    if (item.kind === 'asset') {
      materials.push({ ...fields, url: flags.length === 0 ? item.url : null })
    } else {
      materials.push({ ...fields, text: item.text })
    }
  }

  return {
    materials,
    brand: settings ? { name: settings.brandName, logoUrl: settings.logoUrl ?? null } : null,
    dispute: settings ? { email: settings.disputeEmail } : null,
    statementSharing: settings?.statementSharing ?? 'summary',
  }
}
