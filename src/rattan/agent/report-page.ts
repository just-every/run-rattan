import { ToolRefusal, type ClassAndFacts, type ToolContext, type ToolDefinition } from '../../modules/agent-door/index.ts'
import type { Book, Context, Data } from '../model.ts'
import { maxPageSize } from '../report/filters.ts'

export const pageSchema = {
  type: 'object', required: ['data'], additionalProperties: false,
  properties: {
    revision: { type: 'integer', minimum: 0 },
    data: {
      type: 'object', required: ['start'], additionalProperties: false,
      properties: {
        start: { type: 'string', description: 'First UTC day or instant, inclusive' },
        end: { type: 'string', description: 'Last UTC day or instant, inclusive. Defaults to now.' },
        limit: { type: 'integer', minimum: 1, maximum: maxPageSize },
        offset: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
      },
    },
  },
} satisfies ToolDefinition['inputSchema']

type Page = (book: Book, data: Data, context: Context) => { items: unknown[]; offset: number }

// Offer pages follow append order. Introductions can arrive late and reorder
// a full page, so the latter also require the original workspace revision.
export function pagePolicy(subject: 'invitation' | 'introduction', select: Page) {
  const introductions = subject === 'introduction'
  const tool = introductions ? 'rattan.report.pipeline' : 'rattan.report.recruitment'
  const kind = subject + ' records'
  const targetKind = subject + ' report revision'

  function changed(ctx: ToolContext, revision: number) {
    const next = `Restart the ${subject} read from the first page under current policy.`
    return ctx.approvers.length
      ? new ToolRefusal('approval_evidence_changed', `The approved ${subject} page changed.`, { next })
      : new ToolRefusal('revision_conflict', `The ${subject} report changed.`, { current_revision: revision, next })
  }

  function classify(book: Book, data: Data, context: Context, expected: unknown): ClassAndFacts[] {
    try {
      const { items, offset } = select(book, data, context)
      if (introductions && offset && expected === undefined) throw Error()
      return [{ class: 'sensitive', facts: { measure: items.length, kind } }]
    } catch {
      throw new ToolRefusal('invalid_arguments', `Supply a valid ${subject} window and page.`,
        { next: 'Use data.start and optional end as UTC dates or instants, with optional limit and offset.' +
          (introductions ? ' Include revision when continuing with an offset.' : '') })
    }
  }

  // A resumed read reuses the original reservation. A fresh read can
  // race an append. Always check the page that would actually be returned.
  async function check(ctx: ToolContext, revision: number, result: unknown) {
    const count = introductions ? (result as { introductions: unknown[] }).introductions.length
      : (result as { offers: unknown[] }).offers.length
    const admitted = await ctx.db.prepare(`SELECT json_extract(row,'$.resource.kind') AS kind,
        json_extract(row,'$.resource.id') AS revision, json_extract(row,'$.sponsor.id') AS sponsor,
        json_extract(row,'$.consent') AS consent
      FROM agent_door_audit WHERE id=? AND agent=? AND json_extract(row,'$.tombstone') IS NULL
        AND json_extract(row,'$.tool')=? AND json_extract(row,'$.classes[0].facts.kind')=?
        AND json_extract(row,'$.classes[0].facts.measure')=?`)
      .bind(ctx.operationId, ctx.agent.id, tool, kind, count).first()
    if (!admitted || (introductions && (admitted.kind !== targetKind || admitted.revision !== String(revision) ||
        admitted.sponsor !== ctx.person.id || admitted.consent !== ctx.consent))) throw changed(ctx, revision)
  }

  // The door includes the native target in the owner's approval summary,
  // including when the first page was requested without a known revision.
  const target = (revision: number) => ({ kind: targetKind, id: String(revision) })
  return { classify, check, changed, target }
}
