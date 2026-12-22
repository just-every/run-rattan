import { withheldClasses, independentWithdrawals, withdrawal } from './policy-evidence.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { autonomousPolicy } from './agent-signing.mjs'
import { computers } from './computer.mjs'
import { code, facts } from './recruitment.mjs'
import { baseline, lab, operation, reader, units } from './cases.mjs'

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
  assert.doesNotMatch(JSON.stringify(reply), /owner-1|ops-2|intro-8|try-8|private-|stella-media/)
}

test('Case discovery requires a separate grant. Two eligible actors see only their own cases and membership excludes delegation', async t => {
  const { state, action, page, read, write, offer, current } = await lab(t)
  const metadata = await (await state.send('/.well-known/oauth-protected-resource/mcp')).json()
  const pair = metadata.rattan_company_scopes[name]
  assert.deepEqual(pair, [reader.scope, 'rattan:company:handoff.cases'])
  assert.ok(pair.every(scope => metadata.scopes_supported.includes(scope)))
  const list = async who => (await state.call('tools/list', {}, who)).tools.map(tool => tool.name)
  const { tools } = await state.call('tools/list', {}, reader)
  assert.deepEqual(tools.map(tool => tool.name), [name])
  assert.deepEqual(tools[0].annotations, { readOnlyHint: true, destructiveHint: false, openWorldHint: false })
  assert.deepEqual(tools[0]._meta['com.runeditrun/classes'], ['sensitive'])
  assert.equal(tools[0]._meta['com.runeditrun/scope'], reader.scope)
  assert.deepEqual(Object.keys(tools[0].inputSchema.properties.data.properties).sort(), ['limit', 'offset'])
  const guide = await state.request(new Request('https://rattan.test/docs/agents', { headers: { cookie: state.cookie } }))
  assert.equal(guide.status, 200)
  assert.match(await guide.text(), /rattan\.handoff\.cases/)
  for (const scope of ['rattan:handoff:manage rattan:handoff:read', 'rattan:report:pipeline rattan:workspace:read',
    'rattan:claim:read rattan:partner:read', pair[1]]) {
    assert.ok(!(await list({ scope })).includes(name))
    refused(await read({}, { scope }), 403)
  }
  for (const other of ['handoff.sync', 'handoff.prepare', 'handoff.assign', 'handoff.record_outcome',
    'claim.record', 'workspace.read', 'report.pipeline', 'payout.export']) {
    refused(await state.tool(other, {}, reader), 403)
  }
  const { ops, partner, roster, authorize } = await computers(state, metadata.rattan_company_scopes)
  const admin = { ...ops.token, scope: pair.join(' ') }
  refused(await read({}, admin), 'forbidden')
  await roster('admin', 'admin')
  assert.deepEqual(await list(admin), [name])
  for (const scope of [reader.scope, reader.scope + ' rattan:company:handoff.prepare']) {
    refused(await read({}, { ...ops.token, scope }), 'forbidden')
  }
  const ownerCase = action('owner-1')
  await ownerCase.start()
  await ownerCase.assign('try-8')
  assert.deepEqual((await page({}, undefined, admin)).cases, [])
  const prepare = { ...ops.token, scope: metadata.rattan_company_scopes['rattan.handoff.prepare'].join(' ') }
  const theirs = action('ops-2')
  await theirs.start(prepare)
  // The other actor can prepare a later revision under separate write authority.
  // That preparation neither transfers ownership nor replaces an open attempt.
  ownerCase.plan.revision = 'r2'
  theirs.plan.revision = 'r2'
  await ownerCase.sync()
  await theirs.sync()
  await ownerCase.prepare(prepare)
  await theirs.prepare()
  const ownPage = await page({ limit: 1 })
  assert.deepEqual(ownPage.cases.map(row => row.caseId), ['owner-1'])
  assert.equal(ownPage.cases[0].state, 'verify_original')
  assert.equal(ownPage.cases[0].attemptId, 'try-8')
  assert.equal(ownPage.nextOffset, null)
  const another = await page({ limit: 1 }, undefined, admin)
  assert.deepEqual(another.cases.map(row => row.caseId), ['ops-2'])
  assert.equal(another.nextOffset, null)
  const assign = await authorize('handoff.assign')
  refused(await assign({ data: { caseId: 'owner-1', revision: 'r2', attemptId: 'different' },
    revision: await current(), idempotency_key: 'wrong-owner' }), 'invalid_arguments')
  for (const role of ['sales', 'finance']) {
    if (role === 'finance') await write('partner.set_membership', { id: offer.partnerId,
      contacts: [{ email: offer.email, role }], evidence: 'private-role-change' })
    for (const scope of [reader.scope, pair.join(' ')]) {
      const who = { ...partner.token, scope }
      assert.deepEqual(await list(who), [])
      const denied = await read({}, who)
      refused(denied, 'forbidden')
      assert.equal(facts(denied), undefined)
    }
  }
  await roster('member')
  refused(await read({}, admin), 'forbidden')
})

test('The sensitive limit charges actual rows, including zero, and a continuation must match the retained revision', async t => {
  const { state, action, page, read, current } = await lab(t)
  const late = action('z-last')
  await late.start()
  await action('b-next').start()
  await action('a-first').start()
  const revision = await current()
  const unset = autonomousPolicy()
  unset.rules = [{ id: 'standard', class: 'standard', do: 'autonomous' }]
  await state.adopt(unset)
  refused(await read(), 'policy_unset')
  await state.adopt(policy(2, 3))
  for (const data of [{ limit: 0 }, { limit: 101 }, { limit: 1.2 }, { offset: -1 }, { offset: 1 },
    { offset: 0.1 }, { offset: Number.MAX_SAFE_INTEGER + 1 }, { measure: 0 }, { actor: 'ops' }, { caseId: 'a-first' },
    { partnerId: 'other' }, { state: 'completed' }, { revision }]) {
    const invalid = await read(data)
    refused(invalid, 'invalid_arguments')
    assert.equal(facts(invalid), undefined)
  }
  const over = await read()
  refused(over, 'policy_blocked')
  assert.deepEqual(await withheldClasses(state, over), units(3))
  assert.deepEqual(await usage(state), [])
  const empty = await page({ offset: 3 }, revision)
  assert.deepEqual(empty.cases, [])
  assert.equal(empty.nextOffset, null)
  const first = await page({ limit: 2 })
  assert.deepEqual(first.cases.map(row => row.caseId), ['a-first', 'b-next'])
  assert.equal(first.nextOffset, 2)
  assert.doesNotMatch(JSON.stringify(first), /z-last/)
  await state.reopen()
  const continuation = { limit: 2, offset: first.nextOffset }
  const last = await page(continuation, revision)
  assert.deepEqual(last.cases.map(row => row.caseId), ['z-last'])
  assert.equal(last.nextOffset, null)
  refused(await read({ limit: 1 }), 'policy_blocked')
  assert.equal(await current(), revision)
  assert.deepEqual(await usage(state), [units(0), units(2), units(1)])
  await late.assign('try-8')
  refused(await read(continuation, reader, revision), 'revision_conflict')
  assert.deepEqual(await usage(state), [units(0), units(2), units(1)])
})

test('Owner approval binds even the first page across restart, equal-count changes, consent, Pause, revocation and Stop', independentWithdrawals(async (t, ending) => {
  const { state, action, current, read } = await lab(t)
  const subject = action('intro-8')
  await subject.start()
  const heldPolicy = policy(1, 10, 'approval')
  await state.adopt(heldPolicy)
  const data = { limit: 1 }
  const owner = { cookie: state.cookie }
  const hold = async () => {
    const reply = await read(data)
    assert.equal(reply.resultType, 'input_required')
    assert.equal(reply.structuredContent, undefined)
    const path = '/agents/api/approvals/' + reply._meta['com.runeditrun/approval'].id
    const { approval } = await (await state.send(path, undefined, owner)).json()
    assert.deepEqual(approval.classes, units(1))
    assert.deepEqual(approval.summary.arguments, { data })
    assert.deepEqual(approval.summary.nativeTarget, { kind: 'handoff case revision', id: String(await current()) })
    assert.doesNotMatch(JSON.stringify(approval.summary), /intro-8|try-8|private-|stella/)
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
    const result = (await approved.resume()).structuredContent.result
    assert.equal(result.cases[0].caseId, 'intro-8')
    assert.equal(result.cases[0].state, 'prepared')
  }
  refused(await approved.resume({ limit: 2 }), 'invalid_arguments')
  // The key that asked is short-lived: a later one collects the same receipt under its own consent.
  assert.equal((await approved.resume(data, { ...reader, consent: 'different' })).structuredContent.result.cases[0].caseId, 'intro-8')
  const pending = await hold()
  await subject.assign('try-8')
  assert.equal((await pending.decide('approve')).code, 'approval_evidence_changed')
  refused(await approved.resume(), 'approval_evidence_changed')
  assert.deepEqual(await usage(state), [units(1)])
  const fresh = await hold()
  assert.equal((await fresh.decide('approve')).state, 'executed')
  assert.equal((await fresh.resume()).structuredContent.result.cases[0].attemptState, 'reserved')
  assert.equal((await state.send('/agents/api/pause', { paused: true }, owner)).status, 200)
  refused(await fresh.resume(), 'agents_paused')
  refused(await read(), 'agents_paused')
  assert.equal((await state.send('/agents/api/pause', { paused: false }, owner)).status, 200)
  await state.adopt(policy(1, 1))
  refused(await fresh.resume(), 'approval_authority_lost')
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

test('Review and sensitive usage survive undo with the same retained store', async t => {
  const { state, action, current, read } = await lab(t)
  await action('intro-8').start()
  const revision = await current()
  const document = policy(1, 1, 'review')
  document.reviewers = ['role:owner']
  await state.adopt(document)
  const reply = await read()
  assert.equal(reply.structuredContent.result.cases[0].caseId, 'intro-8')
  const reviews = async () => (await (await state.send('/agents/api/reviews', undefined, { cookie: state.cookie })).json()).reviews
  const original = await reviews()
  assert.equal(original.length, 1)
  assert.equal(original[0].id, reply._meta['com.runeditrun/review'].id)
  assert.deepEqual(original[0].classes, units(1))
  assert.doesNotMatch(JSON.stringify(original), /intro-8|private-|stella/)
  for (const root of baseline ? [baseline, undefined] : [undefined]) {
    await state.reopen(root)
    assert.deepEqual(await reviews(), original)
    assert.deepEqual(await usage(state), [units(1)])
    assert.equal(await current(), revision)
  }
  refused(await read(), 'policy_blocked')
})
