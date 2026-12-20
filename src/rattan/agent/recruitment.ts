import { ToolRefusal, type ClassAndFacts, type ToolContext, type ToolDefinition } from '../../modules/agent-door/index.ts'
import type { Book, Context, Data } from '../model.ts'
import { invitationPage, maxOffers } from '../report/recruitment.ts'

export const recruitmentRead = {
  scope: 'rattan:report:recruitment',
  description: 'Company only. Find invited partners by inclusive UTC offer date using data.start and optional end. ' +
    'Check delivery records, recipient assent, current membership and first evidenced claims and introductions. ' +
    'Page with limit (default 50, maximum 100) and offset. Each returned offer counts as one sensitive record. ' +
    'Deduplicate partner IDs across pages. Keep the same revision when continuing.',
  inputSchema: {
    type: 'object', required: ['data'], additionalProperties: false,
    properties: {
      revision: { type: 'integer', minimum: 0 },
      data: {
        type: 'object', required: ['start'], additionalProperties: false,
        properties: {
          start: { type: 'string', description: 'First UTC day or instant, inclusive' },
          end: { type: 'string', description: 'Last UTC day or instant, inclusive. Defaults to now.' },
          limit: { type: 'integer', minimum: 1, maximum: maxOffers },
          offset: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
        },
      },
    },
  },
} satisfies Pick<ToolDefinition, 'scope' | 'description' | 'inputSchema'>

const kind = 'invitation records'

export function changedPage(ctx: ToolContext, revision: number) {
  const next = 'Restart the invitation read from the first page under current policy.'
  return ctx.approvers.length
    ? new ToolRefusal('approval_evidence_changed', 'The approved invitation page changed.', { next })
    : new ToolRefusal('revision_conflict', 'The invitation report changed.', { current_revision: revision, next })
}

export function invitationFacts(book: Book, data: Data, context: Context): ClassAndFacts[] {
  try {
    const { items } = invitationPage(book, data, context)
    return [{ class: 'sensitive', facts: { measure: items.length, kind } }]
  } catch {
    throw new ToolRefusal('invalid_arguments', 'Supply a valid invitation window and page.',
      { next: 'Use data.start and optional end as UTC dates or instants, with optional limit and offset.' })
  }
}

// A fresh read can race an append. A resumed read reuses the original
// reservation. Neither may disclose a larger page than the door admitted.
export async function checkInvitationPage(ctx: ToolContext, revision: number, count: number) {
  const admitted = await ctx.db.prepare(`SELECT 1 FROM agent_door_audit
    WHERE id=? AND agent=? AND json_extract(row,'$.tombstone') IS NULL
      AND json_extract(row,'$.tool')='rattan.report.recruitment'
      AND json_extract(row,'$.classes[0].facts.kind')=?
      AND json_extract(row,'$.classes[0].facts.measure')=?`)
    .bind(ctx.operationId, ctx.agent.id, kind, count).first()
  if (!admitted) throw changedPage(ctx, revision)
}
