import assert from 'node:assert/strict'

// Classification stays available to the owner even when the caller cannot
// see its facts. Match the exact decision instead of the last call.
export async function withheldClasses(state, reply) {
  const decision = reply._meta['com.runeditrun/decision']
  assert.equal(reply.structuredContent, undefined)
  assert.equal(reply._meta['com.runeditrun/receipt'], undefined)
  for (const item of decision.classes) assert.deepEqual(item.facts, {})
  const audit = await state.send('/agents/api/audit', undefined, { cookie: state.cookie })
  const row = (await audit.json()).rows.find(item => item.id === decision.id)
  assert.deepEqual(row.classes.map(item => item.class), decision.classes.map(item => item.class))
  return row.classes
}

// Signed withdrawals cannot be undone by omitting an ID from the next
// policy. Exercise each ending on its own installation and original grants.
export function independentWithdrawals(run) {
  return async t => {
    for (const ending of ['consent', 'agent', 'stop']) await run(t, ending)
  }
}

export function withdrawal(ending, reader) {
  return ending === 'consent' ? { agents: [], consents: [reader.consent] } : { agents: [reader.act.sub], consents: [] }
}

export async function withdrawnApproval(response) {
  assert.equal(response.status, 200)
  const { approval } = await response.json()
  assert.equal(approval.state, 'refused')
  assert.equal(approval.code, 'approval_authority_lost')
  assert.deepEqual(approval.approvals, [])
}
