import type { ToolContext } from '../../modules/agent-door/index.ts'
import type { Data } from '../model.ts'
import { cohortTarget, target, type CohortProof } from './cohort-proof.ts'
import { cohortBinding } from './report-page.ts'
import { issuedPage } from './cohort-approval.ts'

const day = 86400000
const utcDay = (ctx: ToolContext) => Math.floor(ctx.now() / day) * day

// Only the execution owns usage. An approved read runs under the hold's
// operation ID, even on a later poll. Neither the hold nor the poll paid.
async function execution(ctx: ToolContext, id: string, targetId: string, measure: number, current = false) {
  if (!ctx.consent) return null
  if (current && (ctx.approvers.length > 0) !== !!ctx.approvedReadId) return null
  const start = utcDay(ctx)
  const operation = current ? ctx.operationId : null
  return ctx.db.prepare(`SELECT a.id, json_extract(a.row,'$.decision') AS decision,
      json_extract(a.row,'$.rules[0].rule') AS rule, u.at
    FROM agent_door_audit a JOIN agent_door_usage u ON u.decision_id=a.id
    JOIN agent_door_state s ON s.id=1
    WHERE a.id=? AND json_extract(a.row,'$.id')=a.id
      AND json_extract(a.row,'$.door')='mcp'
      AND json_extract(a.row,'$.agent.id')=a.agent AND json_extract(a.row,'$.agent.specialist') IS u.specialist
      AND json_extract(a.row,'$.role')=? AND json_extract(a.row,'$.client_id') IS ?
      AND json_extract(a.row,'$.rules[0].class')='sensitive'
      AND json_extract(a.row,'$.rules[0].rule') IS NOT NULL
      AND json_extract(a.row,'$.classes')=json_extract(a.evidence,'$.classes')
      AND json_extract(a.row,'$.decision') IN ('approval','review','autonomous')
      AND json_extract(a.row,'$.rules[0].do')=json_extract(a.row,'$.decision')
      AND json_extract(a.row,'$.rules')=json_extract(a.evidence,'$.rules')
      AND json_extract(a.row,'$.decision')=json_extract(a.evidence,'$.result')
      AND json_extract(a.row,'$.operation_id')=coalesce(json_extract(a.row,'$.decision_id'),a.id)
      AND (json_extract(a.row,'$.decision')='approval')=(json_extract(a.row,'$.decision_id') IS NOT NULL)
      AND (? IS NULL OR json_extract(a.row,'$.operation_id')=?)
      AND substr(a.at,1,10)=? AND json_extract(a.row,'$.at')=a.at
      AND a.agent=? AND u.agent=a.agent AND u.seed=? AND u.specialist IS ?
      AND json_extract(a.row,'$.outcome') IN ('done',?)
      AND json_extract(a.row,'$.tombstone') IS NULL
      AND (json_extract(a.row,'$.decision')!='review' OR json_extract(a.row,'$.outcome')='running'
        OR EXISTS (SELECT 1 FROM agent_door_reviews r WHERE r.id=json_extract(a.row,'$.review.id')
          AND json_type(r.saved,'$.tombstone') IS NULL AND json_extract(r.saved,'$.decision_id')=a.id
          AND json_extract(r.saved,'$.principal.person.id')=json_extract(a.row,'$.sponsor.id')
          AND json_extract(r.saved,'$.principal.agent.id')=a.agent
          AND json_extract(r.saved,'$.tool')=json_extract(a.row,'$.tool')
          AND json_extract(r.saved,'$.classes')=json(u.classes)
          AND json_extract(r.saved,'$.reviewers')=json_extract(s.envelope,'$.document.reviewers')))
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
    .bind(id, ctx.person.role, ctx.clientId ?? null, operation, operation,
      new Date(start).toISOString().slice(0, 10), ctx.agent.id, ctx.seed, ctx.agent.specialist ?? null, current ? 'running' : 'done',
      targetId, ctx.person.id, ctx.consent, start, start + day, measure)
    .first<{ id: string; decision: string; rule: string; at: number }>()
}

// A reference locates evidence, never authority. Require the paid report
// and its exact preceding page. The projection checks the byte boundary.
export async function paidReport(ctx: ToolContext, data: Data, proof: CohortProof,
                                 roster: number, expected: unknown) {
  const { continuation, offset, limit = 50 } = data.cohortPage as Data
  if (typeof continuation !== 'string' || expected !== proof.revision) return null
  const [paid, prior = paid, position = '0'] = continuation.split('.')
  const previous = Number(position)
  if (prior === paid && previous !== 0) return null
  if (previous >= Number(offset) || previous + Number(limit) < Number(offset)) return null
  const root = await target(proof, 0)
  const charge = await execution(ctx, paid, root.id, roster)
  if (!charge || (charge.decision === 'approval' &&
      !await issuedPage(ctx, paid, prior === paid ? Number(offset) : null, paid))) return null
  if (prior === paid) return charge
  const last = await target(proof, previous, paid)
  const predecessor = await execution(ctx, prior, last.id, 0)
  if (!predecessor || (predecessor.decision === 'approval' &&
      !await issuedPage(ctx, prior, Number(offset), continuation))) return null
  return charge
}

export async function admitPage(ctx: ToolContext, data: Data, proof: CohortProof,
                                roster: number) {
  const { revision } = proof
  const continuing = (data.cohortPage as Data).continuation !== undefined
  const pageTarget = await cohortTarget(proof, data)
  const call = await execution(ctx, ctx.approvedReadId ?? ctx.operationId, pageTarget.id, continuing ? 0 : roster, true)
  if (!call) throw cohortBinding.changed(ctx, revision)

  const paid = await paidReport(ctx, data, proof, roster, revision)
  if (continuing && !paid) throw cohortBinding.changed(ctx, revision)
  // A zero-unit page can select another review rule. Reviewers belong to
  // the identical policy document above. Approvers and waits belong to rules.
  if (paid && paid.decision !== 'autonomous' &&
      (paid.decision !== call.decision || (paid.decision !== 'review' && paid.rule !== call.rule))) {
    throw cohortBinding.changed(ctx, revision)
  }
  return (page: Data) => {
    if (utcDay(ctx) !== Math.floor(call.at / day) * day) throw cohortBinding.changed(ctx, revision)
    if (page.nextOffset === null || (!paid && page.offset)) return
    page.continuation = paid ? [paid.id, call.id, page.offset].join('.') : call.id
  }
}
