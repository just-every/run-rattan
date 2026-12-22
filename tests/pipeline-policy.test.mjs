import { withheldClasses, independentWithdrawals, withdrawal } from './policy-evidence.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { autonomousPolicy } from './agent-signing.mjs'
import { computers } from './computer.mjs'
import { at, lab, march, operation, reader, units } from './pipeline.mjs'
import { code, facts } from './recruitment.mjs'

const name = 'rattan.' + operation
function policy(max, daily, action = 'autonomous') {
  const document = autonomousPolicy()
  const scope = { class: 'sensitive', agent: reader.act.sub }
  document.rules.push({ id: 'over', ...scope, do: 'blocked' },
    { id: 'allowed', ...scope, seed: 'rattan', max, max_per_day: daily, do: action,
      ...(action === 'approval' ? { approver: ['role:owner'], wait: 'PT1H' } : {}) })
  return document
}

async function usage(state) {
  const { results } = await state.env.DB.prepare('SELECT classes FROM agent_door_usage WHERE agent=? ORDER BY rowid')
    .bind(reader.act.sub).all()
  return results.map(row => JSON.parse(row.classes))
}

function refused(reply, expected) {
  assert.equal(code(reply), expected)
  assert.equal(reply.structuredContent, undefined)
  assert.doesNotMatch(JSON.stringify(reply), /desk-1|iris|stella-media|terms-v1|private-|studio-2/)
}

test('Sensitive policy measures actual introduction pages, with stable tie order, bounded input and revision checks', async t => {
  const { state, read, report, submit, current, milestone } = await lab(t)
  await submit('studio-2', '02')
  await submit('desk-1', '02')
  await submit('third', '03')
  const revision = await current()
  const unset = autonomousPolicy()
  unset.rules = [{ id: 'standard', class: 'standard', do: 'autonomous' }]
  await state.adopt(unset)
  refused(await read(), 'policy_unset')
  await state.adopt(policy(2, 3))
  for (const data of [{}, { start: '2026-02-30' }, { start: '2026-03-01T03:15:00+01:00' }, { start: '9999-01-01' },
    { start: '2026-03-02', end: '2026-03-01' }, ...[{ mode: 'live' }, { limit: 101 }, { limit: 0 }, { limit: 1.2 },
      { offset: -1 }, { offset: 0.1 }, { offset: 1 }, { offset: Number.MAX_SAFE_INTEGER + 1 }, { measure: 0 },
      { claimId: 'desk-1' }, { partnerId: 'iris' }].map(fields => ({ ...march, ...fields }))]) {
    const reply = await read(data)
    refused(reply, 'invalid_arguments')
    assert.equal(facts(reply), undefined)
  }
  const over = await read()
  refused(over, 'policy_blocked')
  assert.deepEqual(await withheldClasses(state, over), units(3))
  assert.deepEqual(await usage(state), [])
  const empty = await report({ start: march.start, end: '2026-03-01T23:59:59.999Z' })
  assert.deepEqual(empty.introductions, [])
  assert.equal(empty.nextOffset, null)
  const first = await report({ ...march, limit: 2 })
  assert.deepEqual(first.introductions.map(row => row.claimId), ['desk-1', 'studio-2'])
  assert.equal(first.nextOffset, 2)
  assert.doesNotMatch(JSON.stringify(first), /third/)
  await state.reopen()
  const next = { ...march, limit: 2, offset: first.nextOffset }
  const last = await report(next, revision)
  assert.deepEqual(last.introductions.map(row => row.claimId), ['third'])
  assert.equal(last.nextOffset, null)
  refused(await read({ start: at('03'), end: at('03') }), 'policy_blocked')
  assert.deepEqual(await usage(state), [units(0), units(2), units(1)])
  assert.equal(await current(), revision)
  await milestone('desk-1', 'event', 'qualified', '04')
  refused(await read(next, reader, revision), 'revision_conflict')
  assert.deepEqual(await usage(state), [units(0), units(2), units(1)])
})

test('Company discovery requires separate consent and native eligibility, including a current exact pair for a roster admin', async t => {
  const { state, read, submit, write, offer } = await lab(t)
  await submit('desk-1', '01')
  const metadata = await (await state.send('/.well-known/oauth-protected-resource/mcp')).json()
  const pair = metadata.rattan_company_scopes[name]
  assert.deepEqual(pair, [reader.scope, 'rattan:company:report.pipeline'])
  assert.ok(pair.every(scope => metadata.scopes_supported.includes(scope)))
  const listed = async who => (await state.call('tools/list', {}, who)).tools.map(tool => tool.name)
  const { tools } = await state.call('tools/list', {}, reader)
  assert.deepEqual(tools.map(tool => tool.name), [name])
  assert.equal(tools[0].annotations.readOnlyHint, true)
  assert.deepEqual(tools[0]._meta['com.runeditrun/classes'], ['sensitive'])
  assert.deepEqual(tools[0].inputSchema.properties.data.required, ['start'])
  for (const scope of ['rattan:report:read rattan:report:recruitment', 'rattan:claim:read rattan:claim:manage',
    'rattan:workspace:read rattan:partner:read', pair[1]]) {
    assert.ok(!(await listed({ scope })).includes(name))
    refused(await read(march, { scope }), 403)
  }
  for (const other of ['claim.read_crm', 'claim.record', 'claim.link_crm', 'workspace.read', 'report.run', 'report.export']) {
    refused(await state.tool(other, {}, reader), 403)
  }
  const { partner, ops, roster, authorize } = await computers(state, metadata.rattan_company_scopes)
  const admin = { ...ops.token, scope: pair.join(' ') }
  refused(await read(march, admin), 'forbidden')
  await roster('admin', 'admin')
  assert.deepEqual(await listed(admin), [name])
  const delegated = await authorize(operation)
  assert.equal((await delegated({ data: march })).structuredContent.result.introductions[0].claimId, 'desk-1')
  for (const scope of [reader.scope, reader.scope + ' rattan:company:report.recruitment']) {
    refused(await read(march, { ...ops.token, scope }), 'forbidden')
  }
  for (const role of ['sales', 'finance']) {
    if (role === 'finance') await write('partner.set_membership', { id: offer.partnerId, contacts: [{ email: offer.email, role }],
      evidence: 'private-role-change' })
    for (const scope of [reader.scope, pair.join(' ')]) {
      const who = { ...partner.token, scope }
      assert.deepEqual(await listed(who), [])
      const response = await read(march, who)
      refused(response, 'forbidden')
      assert.equal(facts(response), undefined)
    }
  }
  await roster('member')
  refused(await delegated({ data: march }), 'forbidden')
})

test('An owner decides a specific page. A late submission cannot replace a row on hold or replay for the same charge', independentWithdrawals(async (t, ending) => {
  const { state, submit, current, read, milestone } = await lab(t)
  await submit('studio-2', '02')
  const heldPolicy = policy(1, 10, 'approval')
  await state.adopt(heldPolicy)
  const data = { ...march, limit: 1 }
  const hold = async () => {
    const reply = await read(data)
    assert.equal(reply.resultType, 'input_required')
    assert.equal(reply.structuredContent, undefined)
    const path = '/agents/api/approvals/' + reply._meta['com.runeditrun/approval'].id
    const owner = { cookie: state.cookie }
    const { approval } = await (await state.send(path, undefined, owner)).json()
    assert.deepEqual(approval.classes, units(1))
    assert.deepEqual(approval.summary.arguments, { data })
    assert.deepEqual(approval.summary.nativeTarget, { kind: 'introduction report revision', id: String(await current()) })
    const { revision, summary_sha256 } = approval
    return {
      decide: async action => (await (await state.send(path + '/' + action, { revision, summary_sha256 }, owner)).json()).approval,
      resume: (input = data, who = reader) => read(input, who, undefined, reply.requestState),
    }
  }
  const denied = await hold()
  assert.equal((await denied.decide('reject')).state, 'rejected')
  refused(await denied.resume(), 'approval_rejected')
  const approved = await hold()
  assert.deepEqual(await usage(state), [])
  assert.equal((await approved.decide('approve')).state, 'executed')
  await state.reopen()
  for (let i = 0; i < 2; i++) {
    assert.equal((await approved.resume()).structuredContent.result.introductions[0].claimId, 'studio-2')
  }
  refused(await approved.resume({ ...data, offset: 1 }), 'invalid_arguments')
  // The key that asked is short-lived: a later one collects the same receipt under its own consent.
  assert.equal((await approved.resume(data, { ...reader, consent: 'unrelated' })).structuredContent.result.introductions[0].claimId, 'studio-2')
  const pending = await hold()
  await submit('desk-1', '01')
  assert.equal((await pending.decide('approve')).code, 'approval_evidence_changed')
  refused(await approved.resume(), 'approval_evidence_changed')
  assert.deepEqual(await usage(state), [units(1)])
  const fresh = await hold()
  assert.equal((await fresh.decide('approve')).state, 'executed')
  assert.equal((await fresh.resume()).structuredContent.result.introductions[0].claimId, 'desk-1')
  await milestone('desk-1', 'ack', 'acknowledged', '02')
  refused(await fresh.resume(), 'approval_evidence_changed')
  // A newer policy is applied as it stands now: this allowance is already spent.
  await state.adopt(policy(1, 1))
  refused(await fresh.resume(), 'policy_blocked')
  await state.adopt(heldPolicy, { paused: true })
  refused(await fresh.resume(), 'agents_paused')
  if (ending !== 'stop') {
    const revoked = withdrawal(ending, reader)
    await state.adopt(heldPolicy, { revoked })
    refused(await fresh.resume(), 401)
    refused(await read(data), 401)
  } else {
    await state.adopt(heldPolicy)
    await state.roster(null, true)
    await state.reopen()
    refused(await fresh.resume(), 401)
    refused(await read(data), 401)
  }
  assert.deepEqual(await usage(state), [units(1), units(1)])
}))

test('The original review and page charge survive a retained-store rollback and restart', async t => {
  const { state, submit, read, current } = await lab(t)
  await submit('desk-1', '01')
  const revision = await current()
  const document = policy(1, 1, 'review')
  document.reviewers = ['role:owner']
  await state.adopt(document)
  const response = await read()
  assert.equal(response.structuredContent.result.introductions[0].claimId, 'desk-1')
  const reviews = async () => (await (await state.send('/agents/api/reviews', undefined, { cookie: state.cookie })).json()).reviews
  const original = await reviews()
  assert.equal(original.length, 1)
  assert.equal(original[0].id, response._meta['com.runeditrun/review'].id)
  assert.deepEqual(original[0].classes, units(1))
  assert.doesNotMatch(JSON.stringify(original), /desk-1|private-|iris|stella-media/)
  const baseline = process.env.RATTAN_BUILT_WORKER === '1' && process.env.RATTAN_BASE_WORKER
  for (const root of baseline ? [baseline, undefined] : [undefined]) {
    await state.reopen(root)
    assert.deepEqual(await reviews(), original)
    assert.deepEqual(await usage(state), [units(1)])
    assert.equal(await current(), revision)
  }
  refused(await read(), 'policy_blocked')
})
