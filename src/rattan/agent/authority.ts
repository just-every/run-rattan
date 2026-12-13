import type { ToolContext } from '../../modules/agent-door/index.ts'

// Recheck the door's admission in the same statement that appends the revision.
// A held call keeps its original decision and pending key until approval completes.
export function writeAuthority(ctx:ToolContext,subject:string|null) {
  const {person,agent,consent,operationId,idempotencyKey}=ctx
  return {
    sql:`EXISTS (
      SELECT 1 FROM oa_operators o
      JOIN agent_door_agents a ON a.sponsor=o.id
      JOIN agent_door_state s ON s.id=1
      JOIN agent_door_audit d ON d.id=? AND d.agent=a.id
      JOIN agent_door_calls c ON c.agent=a.id AND c.key=? AND c.decision_id=d.id
      WHERE o.id=? AND o.status='active' AND o.email=? AND o.role=?
        AND a.id=? AND a.revoked=0 AND a.tombstone IS NULL AND s.local_paused=0
        AND c.state IN ('running','pending') AND json_extract(d.row,'$.tombstone') IS NULL
        AND json_extract(d.row,'$.sponsor.id')=o.id AND json_extract(d.row,'$.role')=o.role
        AND json_extract(d.row,'$.revision')=CASE WHEN s.envelope IS NULL THEN s.local_revision
          ELSE json_extract(s.envelope,'$.revision') END
        AND (s.envelope IS NULL OR (
          json_extract(s.envelope,'$.paused')=0 AND json_extract(s.envelope,'$.exp')>unixepoch()
          AND NOT EXISTS (SELECT 1 FROM json_each(s.envelope,'$.revoked.agents') WHERE value=a.id)
          AND NOT EXISTS (SELECT 1 FROM json_each(s.envelope,'$.revoked.consents') WHERE value=?)))
        AND (? IS NULL OR (s.envelope IS NOT NULL AND EXISTS (
          SELECT 1 FROM bs_settings b WHERE b.singleton=1 AND b.stopped=0 AND (
            (b.owner_id=? AND o.id=(SELECT op.id FROM oa_operators op
              LEFT JOIN oa_bootstrap boot ON boot.claim_id=op.id WHERE op.role='owner'
              ORDER BY boot.claim_id IS NULL,op.created_at,op.id LIMIT 1))
            OR EXISTS (SELECT 1 FROM bs_team t WHERE t.operator_id=o.id AND t.email=o.email
              AND t.state='active' AND t.business_id=? AND t.business_id IS NOT b.owner_id)))))
    )`,
    bindings:[operationId,idempotencyKey,person.id,person.email,person.role,agent.id,
      consent??null,consent??null,subject,subject],
  }
}
