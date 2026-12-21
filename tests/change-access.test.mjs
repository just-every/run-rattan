import { independentWithdrawals, withdrawal } from './policy-evidence.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { retireOperator } from './operator-erasure.mjs'
import { autonomousPolicy, seconds } from './agent-signing.mjs'
import { code, lab, pairs } from './surface-lab.mjs'
import { managerLab, manager, writer, reader, proposal, save, lookup, page, checkChange, retained } from './change-lab.mjs'

function sensitive(action) {
  const policy = autonomousPolicy()
  policy.rules.push({ id: 'sensitive', class: 'sensitive', do: action,
    ...(action === 'approval' && { approver: ['role:owner'], wait: 'PT1H' }) })
  return policy
}

async function decide(state, pending, action) {
  const path = '/agents/api/approvals/' + pending._meta['com.runeditrun/approval'].id
  const owner = { cookie: state.cookie }
  const { approval } = await (await state.send(path, undefined, owner)).json()
  const { revision, summary_sha256 } = approval
  const result = await state.send(path + '/' + action, { revision, summary_sha256 }, owner)
  assert.equal(result.status, 200)
  return (await result.json()).approval.state
}

test('Only the approved execution emits a change, even before the agent resumes', async t => {
  const state = await managerLab(t)
  await state.adopt(sensitive('blocked'))
  assert.equal(code(await state.tool('draft.save', save, writer)), 'policy_blocked')
  await state.adopt(sensitive('approval'))
  const rejected = await state.tool('draft.save', { ...save, idempotency_key: 'rejected' }, writer)
  assert.equal(rejected.resultType, 'input_required')
  assert.equal(await decide(state, rejected, 'reject'), 'rejected')
  const pending = await state.tool('draft.save', save, writer)
  assert.equal(pending.resultType, 'input_required')
  const before = await page(state, reader, undefined, 30)
  assert.deepEqual(before.events.slice(-3).map(e => e.type), ['approval.pending', 'approval.decided', 'approval.pending'])
  assert.deepEqual(await retained(state), [])
  assert.equal((await state.tool('workspace.revision')).structuredContent.revision, 0)
  await state.reopen()
  assert.equal(await decide(state, pending, 'approve'), 'executed')
  const changed = await page(state, reader, before.cursor)
  const [event] = changed.events
  const { operator } = await (await state.account('session', undefined, { cookie: state.cookie })).json()
  checkChange(event, 'draft.save', manager.act, operator)
  const next = await page(state, reader, changed.cursor)
  assert.equal(next.events[0].type, 'approval.decided')
  assert.notEqual(next.cursor, changed.cursor)
  const resume = () => state.tool('draft.save', save, writer, undefined, pending.requestState)
  const first = await resume()
  assert.deepEqual(first.structuredContent, { revision: 1, result: { id: proposal.id } })
  await state.reopen()
  assert.deepEqual((await resume()).structuredContent, first.structuredContent)
  assert.deepEqual(await page(state, reader, before.cursor), changed)
  assert.deepEqual(await page(state, reader, changed.cursor), next)
  assert.deepEqual(await page(state, reader, next.cursor), { events: [], cursor: next.cursor })
  assert.deepEqual(await retained(state), [event])
  await state.adopt(sensitive('blocked'))
  const blocked = await state.tool('draft.read', lookup(event), reader)
  assert.equal(code(blocked), 'policy_blocked')
  assert.equal(blocked.structuredContent, undefined)
  assert.doesNotMatch(JSON.stringify(blocked), /studio-71|trial rate|qualification/)
  await state.adopt(autonomousPolicy())
  assert.equal((await state.tool('draft.read', lookup(event), reader)).structuredContent.result.proposal, proposal.proposal)
})

test('A held delegation lost before approval has no change. Demotion and retirement hide a prior change', async t => {
  const { state, ops, partner, roster } = await lab(t)
  await roster()
  const grant = (who, name) => ({ ...who, scope: ['events:read', ...pairs['rattan.' + name]].join(' ') })
  const write = grant(ops.token, 'draft.save')
  const read = grant(ops.token, 'draft.read')
  const before = await page(state, read, undefined, 20)
  assert.equal((await state.tool('draft.save', save, write)).structuredContent.revision, 1)
  const events = who => page(state, who, before.cursor)
  const [event] = (await events(read)).events
  checkChange(event, 'draft.save', ops.token.act, ops.operator)
  const open = who => state.tool('draft.read', lookup(event), who)
  assert.equal((await open(read)).structuredContent.result.savedBy, ops.operator.email)
  for (const who of [grant(partner.token, 'draft.read'), reader, { ...ops.token, scope: reader.scope },
    { ...ops.token, scope: reader.scope + ' rattan:company:draft.save' }]) {
    const other = await events(who)
    assert.deepEqual(other.events, [])
    assert.match(other.cursor, /^checkpoint:/)
    assert.equal((await open(who)).structuredContent, undefined)
  }
  const reassigned = { ...read, sub: partner.token.sub, email: partner.token.email }
  assert.equal(code(await state.tool('events.list', {}, reassigned)), 401)
  await state.adopt(sensitive('approval'))
  const held = await state.tool('draft.save', { data: { ...proposal, id: 'second' }, revision: 1, idempotency_key: 'second' }, write)
  assert.equal(held.resultType, 'input_required')
  await roster('member')
  assert.equal(await decide(state, held, 'approve'), 'refused')
  await state.adopt(autonomousPolicy())
  assert.deepEqual(await retained(state), [event])
  assert.equal((await state.tool('workspace.revision')).structuredContent.revision, 1)
  assert.deepEqual((await events(read)).events.filter(e => e.type.startsWith('rattan.')), [])
  assert.equal(code(await open(read)), 'forbidden')
  await roster()
  assert.deepEqual((await events(read)).events, [event])
  await state.adopt(sensitive('approval'))
  const pending = await open(read)
  assert.equal(pending.resultType, 'input_required')
  await retireOperator(state, ops, pending)
  await state.adopt(autonomousPolicy())
  await state.reopen()
  await roster()
  assert.equal(code(await state.tool('events.list', {}, read)), 401)
  assert.equal(code(await open(read)), 401)
  assert.equal((await state.tool('draft.read', { data: { id: proposal.id } }, reader)).structuredContent.result.id, proposal.id)
  assert.deepEqual((await events(reader)).events.filter(e => e.type.startsWith('rattan.')), [])
})

test('Signed withdrawal, Pause, consent and agent revocation, and Stop close the feed', independentWithdrawals(async (t, ending) => {
  const state = await managerLab(t)
  const before = await page(state, reader)
  await state.tool('draft.save', save, writer)
  const token = { ...reader, jti: crypto.randomUUID(), exp: seconds() + 300 }
  const rpc = await state.authorize(token)
  const poll = () => rpc('tools/call', { name: 'rattan.events.list', arguments: { after: before.cursor } })
  const [event] = (await poll()).structuredContent.events
  assert.equal(event.type, 'rattan.draft.save')
  assert.equal((await state.revokeAccess(token)).status, 200)
  await state.reopen()
  assert.equal(code(await poll()), 401)
  assert.deepEqual((await page(state, reader, before.cursor)).events, [event])
  const denied = async expected => {
    for (const [name, args] of [['events.list', {}], ['draft.read', lookup(event)]]) {
      const reply = await state.tool(name, args, reader)
      assert.equal(code(reply), expected)
      assert.equal(reply.structuredContent, undefined)
      assert.ok(!JSON.stringify(reply).includes(event.uri))
    }
  }
  await state.adopt(autonomousPolicy(), { paused: true })
  await denied('agents_paused')
  if (ending !== 'stop') {
    await state.adopt(autonomousPolicy(), { revoked: withdrawal(ending, reader) })
    await denied(401)
    if (ending === 'consent') {
      const fresh = { ...reader, consent: 'different-consent' }
      assert.deepEqual((await page(state, fresh, before.cursor, 20)).events.filter(e => e.type.startsWith('rattan.')), [])
      assert.equal(code(await state.tool('draft.read', lookup(event), fresh)), 'invalid_arguments')
    }
    await assert.rejects(state.adopt(autonomousPolicy()), /policy_stale/)
    return denied(401)
  }
  await state.adopt(autonomousPolicy())
  assert.deepEqual((await page(state, reader, before.cursor)).events, [event])
  await state.roster(null, true)
  await state.reopen()
  await denied(401)
}))

test('A copied URI cannot cross clients or restore a natively revoked agent', async t => {
  const state = await managerLab(t)
  const before = await page(state, reader)
  const saved = await state.tool('draft.save', save, writer)
  assert.equal(saved.structuredContent.revision, 1)
  const [event] = (await page(state, reader, before.cursor)).events
  const other = { ...reader, client_id: 'separate-lab-client' }
  assert.deepEqual((await page(state, other, before.cursor)).events, [])
  assert.equal(code(await state.tool('draft.read', lookup(event), other)), 'invalid_arguments')
  const read = () => state.tool('draft.read', lookup(event), reader)
  assert.equal((await read()).structuredContent.result.id, proposal.id)
  const revoke = await state.send('/agents/api/agents/' + manager.act.sub + '/revoke', {}, { cookie: state.cookie })
  assert.equal(revoke.status, 200)
  await state.reopen()
  assert.equal(code(await read()), 401)
  assert.equal(code(await state.tool('events.list', {}, reader)), 401)
  assert.equal(code(await state.tool('draft.save', save, writer)), 401)
  assert.deepEqual((await page(state, { scope: reader.scope }, before.cursor)).events, [])
  const direct = await state.tool('draft.read', { data: saved.structuredContent.result }, { scope: 'rattan:draft:read' })
  assert.equal(direct.structuredContent.result.proposal, proposal.proposal)
})
