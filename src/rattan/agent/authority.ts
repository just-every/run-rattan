import { prepareBearerWrite, type PeopleAdapter, type ToolContext } from '../../modules/agent-door/index.ts'

// Additional signed permission per operation. Old area grants still mean
// exactly what they did before, even for a Business admin. New tools default off.
const delegable = new Set([
  'workspace.revision','workspace.read','programme.read','programme.preview','draft.read','draft.save',
  'partner.invite','partner.set_membership','partner.read',
  'portal.preview','portal.publish_material','portal.read_partner_view',
  'tracking.observe','tracking.issue','tracking.map_code','tracking.inspect',
  'claim.draft','claim.record','claim.read_crm','claim.link_crm','claim.reconcile_shadow','claim.explain','claim.disputes','claim.resolve',
  'source.inspect','source.configure','source.reconcile','commission.explain','commission.preview','commission.reconcile',
  'payout.prepare','payout.export','payout.record_receipts','report.run','report.export','report.recruitment','report.pipeline',
  'migration.preview','migration.reconcile','migration.apply','migration.activate','migration.rollback',
  'handoff.cases','handoff.sync','handoff.prepare','handoff.assign','handoff.record_outcome',
])

export function companyScope(name:string) {
  return delegable.has(name) ? 'rattan:company:'+name : null
}

// Settings and policy have independent trust bindings. Their signed subjects
// identify the installation. The bearer's subject identifies a person instead.
const adminSql = `t.business_role='admin'
  AND EXISTS (SELECT 1 FROM json_each(b.document,'$.team') m
    WHERE json_extract(m.value,'$.id')=t.business_id AND json_extract(m.value,'$.email')=t.email
      AND json_extract(m.value,'$.role')='admin')
  AND json_extract(b.document,'$.iss')=json_extract(s.envelope,'$.iss')
  AND json_extract(b.document,'$.sub')=json_extract(s.envelope,'$.sub')
  AND json_extract(b.document,'$.business')=json_extract(s.envelope,'$.business')`

// Base retains team bindings on team=null and can carry an earlier ID across
// an email-only update. Neither attests an editor for tools or elected review.
type MemberLookup = NonNullable<PeopleAdapter['businessMember']>
export function currentMember(db:D1Database,lookup:MemberLookup):MemberLookup {
  return async person=>{
    const member=await lookup(person)
    if(member?.role!=='editor')return member
    const active=await db.prepare(`SELECT 1 FROM bs_team t JOIN bs_settings b ON b.singleton=1
      JOIN agent_door_state s ON s.id=1
      WHERE b.stopped=0 AND t.operator_id=? AND t.email=? AND t.business_id=? AND t.business_id IS NOT b.owner_id
        AND t.state='active' AND ${adminSql}`).bind(person.id,person.email,member.id).first()
    return active?member:{id:member.id,role:null}
  }
}

// Recheck the door's admission in the same statement that appends the revision.
// A held call keeps its original decision and pending key until approval completes.
// Its yes can come under a newer policy than the one it was asked under: the door
// decides it again and its approval batch binds the write to the policy in force.
export function writeAuthority(ctx:ToolContext,subject:string|null,delegated:boolean) {
  const {person,agent,consent,operationId,idempotencyKey}=ctx
  const approved=Number(Boolean(ctx.approvalBatch))
  return {
    async append(sql:string,bindings:unknown[],rest:D1PreparedStatement[]) {
      const effect=prepareBearerWrite(ctx,sql,...bindings)
      return (ctx.approvalBatch?await ctx.approvalBatch(effect,rest):await ctx.db.batch([effect,...rest]))[0]!
    },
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
        AND (?=1 OR json_extract(d.row,'$.revision')=CASE WHEN s.envelope IS NULL THEN s.local_revision
          ELSE json_extract(s.envelope,'$.revision') END)
        AND (s.envelope IS NULL OR (
          json_extract(s.envelope,'$.paused')=0 AND json_extract(s.envelope,'$.exp')>unixepoch()
          AND NOT EXISTS (SELECT 1 FROM json_each(s.envelope,'$.revoked.agents') WHERE value=a.id)
          AND NOT EXISTS (SELECT 1 FROM json_each(s.envelope,'$.revoked.consents') WHERE value=?)))
        AND (? IS NULL OR (s.envelope IS NOT NULL AND EXISTS (
          SELECT 1 FROM bs_settings b WHERE b.singleton=1 AND b.stopped=0 AND (
            (?=0 AND b.owner_id=? AND o.id=(SELECT op.id FROM oa_operators op
              LEFT JOIN oa_bootstrap boot ON boot.claim_id=op.id WHERE op.role='owner'
              ORDER BY boot.claim_id IS NULL,op.created_at,op.id LIMIT 1))
            OR EXISTS (SELECT 1 FROM bs_team t WHERE t.operator_id=o.id AND t.email=o.email
              AND t.state='active' AND t.business_id=? AND t.business_id IS NOT b.owner_id
              AND (?=0 OR (${adminSql})))))))
    )`,
    bindings:[operationId,idempotencyKey,person.id,person.email,person.role,agent.id,approved,
      consent??null,consent??null,Number(delegated),subject,subject,Number(delegated)],
  }
}
