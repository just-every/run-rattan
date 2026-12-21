import type { ToolContext } from '../../modules/agent-door/index.ts'
import type { Book, Context, Data } from '../model.ts'
import { cohortReference } from '../revision.ts'
import { cohortBinding } from './report-page.ts'

export interface CohortAccess {
  book: Book; revision: number; context: Context; data: Data; delegate?: string
}

// One commitment across offsets. Keep the entire ordered native input, including
// detail outside this page. Advance the domain when projection or packing changes.
export async function cohortProof(ctx: ToolContext, { book, revision, context, data, delegate }: CohortAccess) {
  const installation = await ctx.db.prepare(`SELECT json_extract(envelope,'$.iss') issuer,
    json_extract(envelope,'$.sub') installation, json_extract(envelope,'$.business') business
    FROM agent_door_state WHERE id=1`).first()
  if (!installation?.issuer || !installation.installation || !installation.business) throw cohortBinding.changed(ctx, revision)
  const { cohortPage, ...filters } = data
  const snapshot = await cohortReference(['ordered-book-v1/utc/24KiB', revision, book,
    Object.entries(filters).sort(([a], [b]) => a.localeCompare(b)), (cohortPage as Data)?.limit ?? 50,
    installation.issuer, installation.installation, installation.business, ctx.seed, ctx.origin, ctx.door,
    ctx.person.id, ctx.person.role, ctx.person.email, delegate, context.actor, context.role, context.partnerId,
    ctx.agent.id, ctx.agent.specialist, ctx.clientId, ctx.consent, [...ctx.scopes].sort()])
  return { revision, snapshot }
}

export type CohortProof = Awaited<ReturnType<typeof cohortProof>>

export async function target({ revision, snapshot }: CohortProof, offset: number, paid?: string) {
  const digest = await cohortReference([snapshot, offset, paid])
  return { ...cohortBinding.target(revision), id: revision + ':' + digest }
}

export function cohortTarget(proof: CohortProof, data: Data) {
  const page = data.cohortPage as Data
  const paid = typeof page?.continuation === 'string' ? page.continuation.split('.')[0] : undefined
  return target(proof, typeof page?.offset === 'number' ? page.offset : 0, paid)
}
