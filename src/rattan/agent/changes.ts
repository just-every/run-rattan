import { ToolRefusal, type PeopleAdapter, type ResourceDefinition, type ToolContext } from '../../modules/agent-door/index.ts'
import { isCompany, scope } from '../access.ts'
import { records } from '../membership/records.ts'
import type { Book, Context, Data } from '../model.ts'
import { programmeDrafts } from '../programme/drafts.ts'
import { changeReference } from '../revision.ts'
import { current } from '../store.ts'
import { companyScope } from './authority.ts'
import { describe } from './catalogue.ts'
import { eligibleAdmin, salesIntake } from './discovery.ts'

type Caller = Pick<ToolContext, 'agent' | 'clientId' | 'db' | 'person' | 'scopes'>
type Member = PeopleAdapter['businessMember']
const prefix = 'rattan://changes/'

// A position is a company revision, or the native recording time for a
// partner (never expose a workspace counter). Bind it to one admission,
// sponsor and role. Keep free-text IDs and record content off the feed.
async function address(operation: string, name: string, position: string, subject: string | null,
                       context: Context, id?: unknown) {
  const ref = await changeReference([operation, name, position, subject, context.actor, context.role, context.partnerId, id])
  return prefix + operation + '/' + position + '/' + ref
}

export function changeUri(operation: string, name: string, revision: number, subject: string | null,
                          context: Context, data: Data) {
  const position = isCompany(context) ? String(revision) : 'm' + Date.parse(context.now)
  const id = name === 'draft.save' || name === 'partner.invite' || !isCompany(context)
    ? data.id ?? data.claimId : undefined
  return address(operation, name, position, subject, context, id)
}

// Resolve a partner submission only inside the current, active membership.
// Agent work cannot create an acceptance. That receipt is a read.
async function partnerChange(book: Book, person: Caller['person'], origin: string, name: string,
                             at: string, matches: (ctx: Context, id: unknown) => Promise<boolean>) {
  const now = new Date().toISOString()
  const disputes = name === 'claim.record_dispute'
  if (!disputes && !salesIntake.has(name)) return false
  const collection = disputes ? 'decision.disputes' : name === 'claim.record' ? 'claims.submissions' : 'claims.drafts'
  const time = disputes ? 'occurredAt' : name === 'claim.record' ? 'recordedAt' : 'preparedAt'
  for (const row of book.extra[collection] ?? []) {
    if (row[time] !== at || row.actor !== person.email) continue
    const context = scope(book, person.email, false, row.partnerId, origin, now)
    if ((disputes || context.role === 'sales') && await matches(context, disputes ? row.claimId : row.id)) return true
  }
  return false
}

const readFor: Record<string, string> = {
  'draft.save': 'draft.read', 'partner.invite': 'partner.read', 'partner.set_membership': 'partner.read',
  'programme.publish': 'programme.read', 'claim.record': 'claim.read_crm', 'claim.link_crm': 'claim.read_crm',
}

// The decision outlives the replay key. Require both the original admission
// and the retained event, so a copied URI cannot reopen a tombstoned change.
async function admittedTool(uri: string, operation: string, caller: Caller) {
  const { db, person, agent, clientId } = caller
  const row = await db.prepare(`SELECT json_extract(d.row,'$.tool') AS tool
    FROM agent_door_audit d JOIN agent_door_agents a ON a.id=d.agent
    JOIN agent_door_state s ON s.id=1
    JOIN agent_door_events e ON e.uri=? AND json_extract(e.event,'$.type')=json_extract(d.row,'$.tool')
    WHERE d.id=? AND a.id=? AND a.sponsor=? AND a.revoked=0 AND a.tombstone IS NULL
      AND json_extract(e.event,'$.tombstone') IS NULL
      AND json_extract(e.event,'$.actor.agent.id')=a.id AND json_extract(e.event,'$.actor.for.id')=a.sponsor
      AND json_extract(d.row,'$.tombstone') IS NULL AND json_extract(d.row,'$.sponsor.id')=a.sponsor
      AND json_extract(d.row,'$.role')=? AND json_extract(d.row,'$.client_id') IS ?
      AND NOT EXISTS (SELECT 1 FROM json_each(s.envelope,'$.revoked.consents')
        WHERE value=json_extract(d.row,'$.consent'))`)
    .bind(uri, operation, agent.id, person.id, person.role, clientId ?? null).first<{ tool: string }>()
  return row?.tool.startsWith('rattan.') ? row.tool.slice('rattan.'.length) : null
}

async function companyChange(db: D1Database, book: Book, context: Context, name: string,
                             position: string, matches: (ctx: Context, id?: unknown) => Promise<boolean>) {
  const saved = await db.prepare(`SELECT occurred_at AS at FROM rattan_revisions
    WHERE revision=? AND operation=? AND actor=?`).bind(Number(position), name, context.actor).first<{ at: string }>()
  if (!saved) return null
  if (name === 'draft.save') {
    for (const draft of programmeDrafts(book)) {
      if (draft.savedAt === saved.at && draft.savedBy === context.actor && await matches(context, draft.id))
        return { name, id: draft.id }
    }
    return null
  }
  if (name === 'partner.invite') {
    for (const item of records(book)) {
      if (item.at !== saved.at || (item.kind !== 'invite' && item.kind !== 'delivery' && item.kind !== 'withdrawal')) continue
      const id = item.kind === 'invite' ? item.id : item.inviteId
      if (await matches(context, id) && records(book).some(r => r.kind === 'invite' && r.id === id)) return { name, id }
    }
    return null
  }
  return await matches(context) ? { name } : null
}

// Base checks current event policy. For a record, require the corresponding
// native grant on this same call. The original decision can still be marked
// pending after approved execution. Only a committed record can match.
async function resolveChange(uri: string, caller: Caller, member: Member, origin: string, snapshot?: Book) {
  const { db, person, scopes } = caller
  const match = /^rattan:\/\/changes\/([a-f0-9-]{36})\/(m?[0-9]{1,15})\/[a-f0-9]{64}$/.exec(uri)
  if (!match || !person.active || !scopes.includes('events:read')) return null
  const [, operation, position] = match
  const name = await admittedTool(uri, operation, caller)
  if (!name) return null
  const partner = position.startsWith('m')
  const permission = partner ? name : readFor[name] ?? name
  const { area, readOnly } = describe(permission)
  if (!scopes.includes('rattan:' + area + (readOnly ? ':read' : ':manage'))) return null
  const extra = companyScope(permission)
  const delegated = !partner && person.role !== 'owner'
  // On a shared tool the extra selects company delegation, even for a sales contact.
  if (partner && (person.role === 'owner' || extra && scopes.includes(extra))) return null
  if (delegated && (!extra || !scopes.includes(extra))) return null
  const book = snapshot ?? (await current(db)).book
  const identity = delegated ? await eligibleAdmin(book, person, member) : await member?.(person)
  if (!identity) return null
  const matches = async (context: Context, id?: unknown) =>
    uri === await address(operation, name, position, identity.id, context, id)
  if (partner) {
    const active = await db.prepare(`SELECT 1 FROM bs_team
      WHERE operator_id=? AND email=? AND business_id=? AND state='active'`)
      .bind(person.id, person.email, identity.id).first()
    if (!active) return null
    const at = new Date(Number(position.slice(1))).toISOString()
    return await partnerChange(book, person, origin, name, at, matches) ? { name } : null
  }
  const context: Context = { role: delegated ? 'delegate' : 'owner',
    actor: person.email, origin, now: new Date().toISOString() }
  return companyChange(db, book, context, name, position, matches)
}

// The door uses resource.read as its delivery-time visibility predicate.
// Keep the resources capability off. No template or content is published.
export function changes(people: PeopleAdapter, origin: string): ResourceDefinition {
  return {
    uriTemplate: prefix + '{operation}/{position}/{reference}', name: 'Programme change',
    scope: 'events:read', classes: ['standard'], classify: () => [{ class: 'standard', facts: { measure: 1 } }],
    async read(uri, caller) {
      const person = await people.person(caller.person.id)
      if (!person?.active || person.email !== caller.person.email || person.role !== caller.person.role) return null
      return await resolveChange(uri, caller, people.businessMember, origin) ? { json: {} } : null
    },
  }
}

// Keep literal IDs (including arbitrary invitation IDs) distinct from URI
// references. Resolve before both classification and execution. Older
// Workers reject the object as an invalid ID, avoiding a partner list request.
export async function changeSelector(name: 'draft.read' | 'partner.read', data: Data, ctx: ToolContext,
                                     member: Member, book: Book): Promise<Data> {
  const draft = name === 'draft.read'
  const field = draft ? 'id' : 'inviteId'
  const value = data[field]
  if (!value || typeof value !== 'object' || !Object.hasOwn(value, 'eventUri')) return data
  const { eventUri } = value as Data
  if (Object.keys(data).length === 1 && Object.keys(value).length === 1 && typeof eventUri === 'string') {
    const target = await resolveChange(eventUri, ctx, member, ctx.origin, book)
    if (target?.id && target.name === (draft ? 'draft.save' : 'partner.invite')) return { [field]: target.id }
  }
  throw new ToolRefusal('invalid_arguments', 'Supply only a visible change URI for this record.',
    { next: 'Check current read access and events:read together, or use the saved record ID.' })
}
