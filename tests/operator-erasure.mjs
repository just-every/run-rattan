import assert from 'node:assert/strict'
import { agentErasureStatements, operatorPolicyRefs } from '../src/modules/agent-door/index.ts'

// Inventory for the disposable operator-retirement journey. Select the
// operator's door history, including the original signed subject of a hold.
// The programme journal and native account have separate retention rules.
const selected = (table, columns, sql, ...params) =>
  ({ table: 'agent_door_' + table, columns: columns.split(' '), match: { sql, params } })
const keep = (table, columns, unrelated) =>
  ({ table: 'agent_door_' + table, columns: columns.split(' '), unrelated })
const map = { artifacts: [
  { table: 'agent_door_state', columns: ['id','envelope','local_document','local_revision','local_paused','decision_lock','decision_until'], retire: { refs: 'refs' } },
  selected('agents', 'id name specialist sponsor sponsor_name revoked window requests tombstone', 'sponsor=?', 'operator'),
  selected('audit', 'sequence id at agent classes row evidence', "json_extract(row,'$.sponsor.id')=?", 'operator'),
  selected('calls', 'agent key digest decision_id created_at state outcome expires_at',
    'agent IN (SELECT id FROM agent_door_agents WHERE sponsor=?)', 'operator'),
  selected('approvals', 'id state saved approvals result version',
    "json_extract(saved,'$.businessAuthority.subject')=? OR json_extract(saved,'$.principal.person.id')=?", 'subject','operator'),
  selected('reviews', 'id state saved marked_by marked_at version',
    "json_extract(saved,'$.principal.person.id')=? OR marked_by=?", 'operator','operator'),
  selected('events', 'sequence id uri event', "json_extract(event,'$.actor.for.id')=?", 'operator'),
  selected('usage', 'decision_id at seed specialist agent classes',
    'agent IN (SELECT id FROM agent_door_agents WHERE sponsor=?)', 'operator'),
  keep('relay', 'sequence decision_id business', 'Decision and installation references'),
  keep('access_revocations', 'issuer origin business installation_id token_id token_exp', 'Preserve token denials'),
  keep('retired_refs', 'digest marker', 'Retirement digests'),
  keep('replay_aliases', 'agent alias call_id tombstone', 'Keep replay suppression'),
  keep('installer_grants', 'id token_hash request_jti kid agent agent_name job scopes sponsor issued_at expires_at revoked_at revoked_by revoked_person',
    'No installer grants in this journey'),
  keep('standing_approvals', 'id business installation owner native_owner surface rule classes granted_at granted_by_approval revoked_at revoked_by',
    'The owner’s lasting yes to a kind of customer send. It names no customer'),
] }

export async function retireOperator(state, ops, held) {
  const db = state.env.DB
  const operator = ops.operator.id, subject = ops.token.sub
  const refs = JSON.stringify(await operatorPolicyRefs(db, operator))
  const id = held._meta['com.runeditrun/approval'].id
  const read = () => db.prepare('SELECT saved,approvals,result FROM agent_door_approvals WHERE id=?').bind(id).first()
  assert.equal(JSON.parse((await read()).saved).businessAuthority.subject, subject)
  const tombstone = { erasure_id: crypto.randomUUID(), at: new Date().toISOString() }
  await db.batch(await agentErasureStatements({
    db, map, subject: { operator, subject, refs }, secret: state.env.SESSION_SECRET, tombstone,
    checkpoint: async () => [], // No archives or transfers in this isolated store.
  }))
  const row = await read()
  assert.deepEqual(JSON.parse(row.saved).tombstone, tombstone)
  assert.equal(JSON.parse(row.result).code, 'subject_erased')
  for (const value of [operator, subject, ops.operator.email, 'businessAuthority', 'summary_sha256']) {
    assert.ok(!JSON.stringify(row).includes(value))
  }
  assert.equal((await state.send('/agents/api/approvals/' + id + '/approve', {}, { cookie: state.cookie })).status, 409)
}
