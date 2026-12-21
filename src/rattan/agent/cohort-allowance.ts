import type { ToolContext } from '../../modules/agent-door/index.ts'
import type { Data } from '../model.ts'
import { cohortReference } from '../revision.ts'
import { cohortBinding } from './report-page.ts'

// The door saves the native target in the admission and approval summary.
// Commit to the request without putting filter values or identities in the ID.
// A continued page also names its paid report, so two walks cannot be spliced.
async function target(ctx: ToolContext, data: Data, revision: number, delegate: string | undefined,
                      offset: number, paid?: string) {
  const { cohortPage, ...filters } = data
  const digest = await cohortReference([revision, Object.entries(filters).sort(([a], [b]) => a.localeCompare(b)),
    (cohortPage as Data)?.limit ?? 50, offset, paid, ctx.seed, ctx.origin, ctx.person.id, ctx.person.role,
    ctx.person.email, delegate, ctx.agent.id, ctx.agent.specialist, ctx.clientId, ctx.consent, [...ctx.scopes].sort()])
  return { ...cohortBinding.target(revision), id: revision + ':' + digest }
}

export function cohortTarget(ctx: ToolContext, { data, revision, delegate }: {
  data: Data; revision: number; delegate?: string
}) {
  const page = data.cohortPage as Data
  const paid = typeof page?.continuation === 'string' ? page.continuation.split('.')[0] : undefined
  return target(ctx, data, revision, delegate, typeof page?.offset === 'number' ? page.offset : 0, paid)
}

// A reference locates evidence, never authority. Require a completed full
// charge today and the exact preceding page under this same policy revision.
export async function paidReport(ctx: ToolContext, data: Data, revision: number, delegate: string | undefined,
                                 roster: number, expected: unknown) {
  const { continuation, offset, limit = 50 } = data.cohortPage as Data
  if (typeof continuation !== 'string' || expected !== revision) return null
  const [paid, prior = paid, position = '0'] = continuation.split('.')
  const previous = Number(position)
  if (prior === paid && previous !== 0) return null
  if (previous >= Number(offset) || previous + Number(limit) < Number(offset)) return null
  const root = await target(ctx, data, revision, delegate, 0)
  const last = prior === paid ? root : await target(ctx, data, revision, delegate, previous, paid)
  const day = 86400000
  const start = Math.floor(ctx.now() / day) * day
  return ctx.db.prepare(`SELECT r.id FROM agent_door_audit r
    JOIN agent_door_usage u ON u.decision_id=r.id
    JOIN agent_door_audit p ON p.id=?
    JOIN agent_door_usage previous_usage ON previous_usage.decision_id=p.id
    JOIN agent_door_state s ON s.id=1
    WHERE r.id=? AND r.agent=? AND p.agent=r.agent AND u.agent=r.agent AND u.seed=?
      AND json_extract(r.row,'$.outcome')='done' AND json_extract(p.row,'$.outcome')='done'
      AND json_extract(r.row,'$.tombstone') IS NULL AND json_extract(p.row,'$.tombstone') IS NULL
      AND json_extract(r.row,'$.resource.kind')='cohort report revision'
      AND json_extract(p.row,'$.resource.kind')=json_extract(r.row,'$.resource.kind')
      AND json_extract(r.row,'$.tool')='rattan.report.run' AND json_extract(p.row,'$.tool')='rattan.report.run'
      AND json_extract(r.row,'$.resource.id')=? AND json_extract(p.row,'$.resource.id')=?
      AND json_extract(r.row,'$.revision')=json_extract(s.envelope,'$.revision')
      AND json_extract(p.row,'$.revision')=json_extract(r.row,'$.revision')
      AND u.at>=? AND u.at<? AND json_extract(u.classes,'$[0].class')='sensitive'
      AND json_extract(u.classes,'$[0].facts.kind')='partner records'
      AND json_extract(u.classes,'$[0].facts.measure')=?`)
    .bind(prior, paid, ctx.agent.id, ctx.seed, root.id, last.id, start, start + day, roster).first<string>('id')
}

export async function finishPage(ctx: ToolContext, data: Data, revision: number, delegate: string | undefined,
                                 roster: number, page: Data) {
  const paid = await paidReport(ctx, data, revision, delegate, roster, revision)
  if (!paid && (data.cohortPage as Data).continuation !== undefined) throw cohortBinding.changed(ctx, revision)
  if (page.nextOffset === null || (!paid && page.offset)) return

  // An approval's execution owns the usage row. Its pending decision and
  // later polling calls do not. Replays reuse the same accounting reference.
  const decision = ctx.approvers.length
    ? await ctx.db.prepare(`SELECT a.id FROM agent_door_audit a JOIN agent_door_usage u ON u.decision_id=a.id
        WHERE a.agent=? AND json_extract(a.row,'$.decision_id')=?
          AND json_extract(a.row,'$.outcome') IN ('running','done') ORDER BY a.sequence DESC LIMIT 1`)
      .bind(ctx.agent.id, ctx.operationId).first<string>('id')
    : ctx.operationId
  if (!decision) throw cohortBinding.changed(ctx, revision)
  page.continuation = paid ? [paid, decision, page.offset].join('.') : decision
}
