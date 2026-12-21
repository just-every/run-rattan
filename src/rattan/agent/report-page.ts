import { ToolRefusal, type ClassAndFacts, type ToolContext, type ToolDefinition } from '../../modules/agent-door/index.ts'
import type { Book, Context, Data } from '../model.ts'
import { maxPageSize } from '../report/filters.ts'

const paging = {
  limit: { type: 'integer', minimum: 1, maximum: maxPageSize },
  offset: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
}

const pageSchema = {
  type: 'object', required: ['data'], additionalProperties: false,
  properties: {
    revision: { type: 'integer', minimum: 0 },
    data: {
      type: 'object', required: ['start'], additionalProperties: false,
      properties: {
        start: { type: 'string', description: 'First UTC day or instant, inclusive' },
        end: { type: 'string', description: 'Last UTC day or instant, inclusive. Defaults to now.' },
        ...paging,
      },
    },
  },
} satisfies ToolDefinition['inputSchema']

const listSchema = {
  ...pageSchema,
  properties: {
    revision: pageSchema.properties.revision,
    data: { type: 'object', additionalProperties: false, properties: paging },
  },
} satisfies ToolDefinition['inputSchema']

type Page = (book: Book, data: Data, context: Context) => { items: unknown[]; offset: number }

// Offer pages follow append order. Late submissions and case transitions
// can reorder even a full page, so bind those reads to the original revision.
const pages = {
  invitation: { tool: 'rattan.report.recruitment', rows: 'offers', schema: pageSchema, revisionBound: false },
  introduction: { tool: 'rattan.report.pipeline', rows: 'introductions', schema: pageSchema, revisionBound: true },
  'handoff case': { tool: 'rattan.handoff.cases', rows: 'cases', schema: listSchema, revisionBound: true },
  'partner dispute': { tool: 'rattan.claim.disputes', rows: 'disputes', schema: listSchema, revisionBound: true },
}

export function pagePolicy(subject: keyof typeof pages, select: Page) {
  const { tool, rows, schema, revisionBound } = pages[subject]
  const kind = subject + ' records'
  const targetKind = subject + (schema === listSchema ? ' revision' : ' report revision')

  function classify(book: Book, data: Data, context: Context, expected: unknown): ClassAndFacts[] {
    try {
      const { items, offset } = select(book, data, context)
      if (revisionBound && offset && expected === undefined) throw Error()
      return [{ class: 'sensitive', facts: { measure: items.length, kind } }]
    } catch {
      if (schema === listSchema) throw new ToolRefusal('invalid_arguments', `Supply a valid ${subject} page.`,
        { next: 'Use empty data or optional limit and offset. Include revision for a positive offset.' })
      throw new ToolRefusal('invalid_arguments', `Supply a valid ${subject} window and page.`,
        { next: 'Use data.start and optional end as UTC dates or instants, with optional limit and offset.' +
          (revisionBound ? ' Include revision when continuing with an offset.' : '') })
    }
  }

  const binding = pageBinding(subject, tool, kind, targetKind, revisionBound)
  async function check(ctx: ToolContext, revision: number, result: unknown) {
    await binding.check(ctx, revision, (result as Record<string, unknown[]>)[rows].length)
  }
  return { tool, classify, ...binding, check, schema, revisionBound }
}

export const cohortBinding = pageBinding('cohort', 'rattan.report.run', 'partner records', 'cohort report revision', true)

function pageBinding(subject: string, tool: string, kind: string, targetKind: string, revisionBound: boolean) {
  function changed(ctx: ToolContext, revision: number) {
    const next = `Restart the ${subject} read from the first page under current policy.`
    return ctx.approvers.length
      ? new ToolRefusal('approval_evidence_changed', `The approved ${subject} page changed.`, { next })
      : new ToolRefusal('revision_conflict', `The ${subject} report changed.`,
        { ...(subject !== 'cohort' && { current_revision: revision }), next })
  }

  // A resumed read reuses the original reservation. A fresh read can
  // race an append. Always check the page that would actually be returned.
  async function check(ctx: ToolContext, revision: number, count: number, targetId = String(revision)) {
    const admitted = await ctx.db.prepare(`SELECT json_extract(row,'$.resource.kind') AS kind,
        json_extract(row,'$.resource.id') AS revision, json_extract(row,'$.sponsor.id') AS sponsor,
        json_extract(row,'$.consent') AS consent
      FROM agent_door_audit WHERE id=? AND agent=? AND json_extract(row,'$.tombstone') IS NULL
        AND json_extract(row,'$.tool')=? AND json_extract(row,'$.classes[0].facts.kind')=?
        AND json_extract(row,'$.classes[0].facts.measure')=?`)
      .bind(ctx.operationId, ctx.agent.id, tool, kind, count).first()
    if (!admitted || (revisionBound && (admitted.kind !== targetKind || admitted.revision !== targetId ||
        admitted.sponsor !== ctx.person.id || admitted.consent !== ctx.consent))) throw changed(ctx, revision)
  }

  // The door includes the native target in the owner's approval summary,
  // including when the first page was requested without a known revision.
  const target = (revision: number) => ({ kind: targetKind, id: String(revision) })
  return { check, changed, target }
}
