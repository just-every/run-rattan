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

const day = 86400000
const utcDay = (ctx: ToolContext) => Math.floor(ctx.now() / day) * day

// Only the execution owns usage. An approved read runs under the hold's
// operation ID, even on a later poll. Neither the hold nor the poll paid.
async function execution(ctx: ToolContext, id: string, targetId: string, measure: number, current = false) {
  if (!ctx.consent) return null
  const approved = current && ctx.approvers.length > 0
  const start = utcDay(ctx)
  return ctx.db.prepare(`SELECT a.id, json_extract(a.row,'$.decision') AS decision,
      json_extract(a.row,'$.rules[0].rule') AS rule, u.at
    FROM agent_door_audit a JOIN agent_door_usage u ON u.decision_id=a.id
    JOIN agent_door_state s ON s.id=1
    WHERE ${approved ? "json_extract(a.row,'$.decision_id')" : 'a.id'}=?
      AND a.agent=? AND u.agent=a.agent AND u.seed=? AND u.specialist IS ?
      AND json_extract(a.row,'$.outcome') IN ('done',?)
      AND json_extract(a.row,'$.tombstone') IS NULL
      AND json_extract(a.row,'$.tool')='rattan.report.run'
      AND json_extract(a.row,'$.resource.kind')='cohort report revision'
      AND json_extract(a.row,'$.resource.id')=?
      AND json_extract(a.row,'$.sponsor.id')=? AND json_extract(a.row,'$.consent')=?
      AND json_extract(a.row,'$.revision')=json_extract(s.envelope,'$.revision')
      AND json_extract(a.evidence,'$.document')=json_extract(s.envelope,'$.document')
      AND u.at>=? AND u.at<? AND json_extract(u.classes,'$[0].class')='sensitive'
      AND json_extract(u.classes,'$[0].facts.kind')='partner records'
      AND json_extract(u.classes,'$[0].facts.measure')=?
      AND json_extract(a.row,'$.classes')=json(u.classes)`)
    .bind(id, ctx.agent.id, ctx.seed, ctx.agent.specialist ?? null, current ? 'running' : 'done',
      targetId, ctx.person.id, ctx.consent, start, start + day, measure)
    .first<{ id: string; decision: string; rule: string; at: number }>()
}

// A reference locates evidence, never authority. Require the paid report
// and its exact preceding page. The projection checks the byte boundary.
export async function paidReport(ctx: ToolContext, data: Data, revision: number, delegate: string | undefined,
                                 roster: number, expected: unknown) {
  const { continuation, offset, limit = 50 } = data.cohortPage as Data
  if (typeof continuation !== 'string' || expected !== revision) return null
  const [paid, prior = paid, position = '0'] = continuation.split('.')
  const previous = Number(position)
  if (prior === paid && previous !== 0) return null
  if (previous >= Number(offset) || previous + Number(limit) < Number(offset)) return null
  const root = await target(ctx, data, revision, delegate, 0)
  const charge = await execution(ctx, paid, root.id, roster)
  if (!charge || prior === paid) return charge
  const last = await target(ctx, data, revision, delegate, previous, paid)
  return await execution(ctx, prior, last.id, 0) ? charge : null
}

export async function admitPage(ctx: ToolContext, data: Data, revision: number, delegate: string | undefined,
                                roster: number) {
  const continuing = (data.cohortPage as Data).continuation !== undefined
  const pageTarget = await cohortTarget(ctx, { data, revision, delegate })
  const call = await execution(ctx, ctx.operationId, pageTarget.id, continuing ? 0 : roster, true)
  if (!call) throw cohortBinding.changed(ctx, revision)

  const paid = await paidReport(ctx, data, revision, delegate, roster, revision)
  if (continuing && !paid) throw cohortBinding.changed(ctx, revision)
  // Zero additional records can select a different threshold rule. Never
  // drop the report's review or substitute a different set of approvers.
  if (paid && paid.decision !== 'autonomous' && (paid.decision !== call.decision || paid.rule !== call.rule)) {
    throw cohortBinding.changed(ctx, revision)
  }
  return (page: Data) => {
    if (utcDay(ctx) !== Math.floor(call.at / day) * day) throw cohortBinding.changed(ctx, revision)
    if (page.nextOffset === null || (!paid && page.offset)) return
    page.continuation = paid ? [paid.id, call.id, page.offset].join('.') : call.id
  }
}
