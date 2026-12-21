import type { ToolContext } from '../../modules/agent-door/index.ts'
import { readResult } from '../../modules/agent-door/fixed-read.ts'
import { tokenRevocationSql } from '../../modules/agent-access-revocation/index.ts'

// Base authenticates the running approval and its polls. A new page has a
// different operation, so also verify the retained executions it relies on.
export async function issuedPage(ctx: ToolContext, execution: string, nextOffset: number | null, continuation: string) {
  const record = await ctx.db.prepare(`SELECT e.row, e.evidence, p.saved, p.approvals, p.result
    FROM agent_door_audit e JOIN agent_door_audit h ON h.id=json_extract(e.row,'$.decision_id')
    JOIN agent_door_approvals p ON p.id=json_extract(e.row,'$.approval.id')
    WHERE e.id=? AND p.state='executed' AND json_extract(p.saved,'$.decision_id')=h.id
      AND json_extract(p.saved,'$.principal.operationId')=h.id
      AND json_extract(p.saved,'$.withdrawn') IS NULL AND json_extract(p.saved,'$.tombstone') IS NULL
      AND json_extract(p.saved,'$.evidence')=json(h.evidence)
      AND json_extract(h.row,'$.tombstone') IS NULL AND json_extract(h.row,'$.id')=h.id
      AND json_extract(h.row,'$.operation_id')=h.id AND json_extract(h.row,'$.outcome')='pending'
      AND json_extract(h.row,'$.approval.id')=p.id AND json_extract(h.row,'$.decision')='approval'
      AND json_extract(h.row,'$.resource')=json_extract(e.row,'$.resource')
      AND json_extract(h.row,'$.rules')=json_extract(e.row,'$.rules')
      AND json_extract(h.row,'$.classes')=json_extract(e.row,'$.classes')
      AND json_extract(p.result,'$.execution_id')=e.id AND json_extract(p.result,'$.outcome')='done'
      AND json_extract(p.result,'$.receipt.approval_id')=p.id AND json_extract(p.result,'$.receipt.decision_id')=h.id
      AND json_extract(p.result,'$.result.result.nextOffset') IS NOT NULL
      AND (? IS NULL OR json_extract(p.result,'$.result.result.nextOffset')=?)
      AND json_extract(p.result,'$.result.result.continuation')=?`)
    .bind(execution, nextOffset, nextOffset, continuation)
    .first<{ row: string; evidence: string; saved: string; approvals: string; result: string }>()
  if (!record) return false
  const saved = JSON.parse(record.saved), evidence = JSON.parse(record.evidence)
  const authority = saved.businessAuthority
  if (!authority || !(Date.parse(saved.expires_at) > ctx.now()) || !evidence.fixedRead ||
      evidence.fixedRead !== saved.evidence.fixedRead || evidence.readResult !== await readResult(saved,
        JSON.parse(record.approvals), JSON.parse(record.result), JSON.parse(record.row), evidence)) return false
  return !await ctx.db.prepare(tokenRevocationSql).bind(authority.issuer, authority.origin, authority.business,
    authority.installation, authority.tokenId, authority.exp).first()
}
