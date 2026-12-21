import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderAgentSurface } from '../scripts/agent-surface.mjs'
import { autonomousPolicy } from './agent-signing.mjs'
import { bytes, code, lab, pairs, primaries, surface, tools } from './surface-lab.mjs'

test('the committed surface regenerates byte for byte and satisfies the Base contract', () => {
  assert.equal(bytes, renderAgentSurface())
  assert.equal(surface.discovery.authorization, false)
  for (const tool of tools.values()) {
    assert.ok(tool.visibleTo.length > 0)
    for (const role of tool.visibleTo) assert.ok(surface.discovery.roles[role])
    assert.equal(tool.visibleTo.includes('rosterAdmin'), Object.hasOwn(pairs, tool.name))
  }
})

test('company discovery matches every primary and only the exact eligible admin pair', async t => {
  const { state, ops, roster, supported, list, authorize } = await lab(t)
  const owner = await authorize({}, primaries)
  const discovery = await owner('server/discover', {})
  assert.deepEqual(discovery._meta['com.runeditrun/capabilities'].declared, surface.capabilities)
  assert.deepEqual(discovery._meta['com.runeditrun/notTools'], surface.notTools)
  assert.ok(discovery.instructions.includes(surface.specialist))
  assert.deepEqual((await owner('resources/templates/list', {})).resourceTemplates, surface.resources)
  assert.deepEqual((await owner('prompts/list', {})).prompts.map(p => p.name).sort(),
    ['assemble_close', 'compare_migration', 'first_referral', 'review_claim'])
  const company = await list({}, ['owner'])
  assert.ok(company.includes('rattan.programme.publish'))
  assert.ok(!company.includes('rattan.partner.record_acceptance') && !company.includes('rattan.claim.record_dispute'))
  for (const grant of primaries) await list({}, ['owner'], [grant])
  assert.deepEqual(await list(ops.token, [], supported), ['rattan.events.list'])
  await roster()
  const admin = ['rosterAdmin']
  assert.deepEqual(await list(ops.token, admin, primaries), ['rattan.events.list'])
  assert.deepEqual(await list(ops.token, admin, supported), [...Object.keys(pairs), 'rattan.events.list'].sort())
  for (const [name, pair] of Object.entries(pairs)) {
    assert.deepEqual(await list(ops.token, admin, pair), [name])
    assert.deepEqual(await list(ops.token, admin, [pair[1]]), [])
  }
  const pair = pairs['rattan.draft.save']
  const args = { data: { id: 'private', proposal: 'Compare rates.' }, revision: 0, idempotency_key: crypto.randomUUID() }
  const save = async grants => (await authorize(ops.token, grants))('tools/call', { name: 'rattan.draft.save', arguments: args })
  assert.equal(code(await save([pair[0]])), 'forbidden')
  assert.equal(code(await save([pair[1]])), 403)
  assert.equal(code(await save([pair[0], pairs['rattan.draft.read'][1]])), 'forbidden')
  const result = (await save(pair)).structuredContent
  assert.equal(result.revision, 1)
  assert.deepEqual((await save(pair)).structuredContent, result)
  await roster('member')
  assert.deepEqual(await list(ops.token, [], pair), [])
  assert.equal(code(await save(pair)), 'forbidden')
  assert.equal((await state.tool('workspace.revision')).structuredContent.revision, 1)
})

test('listed, unanswered, blocked, paused and revoked access are distinct', async t => {
  const { state, authorize } = await lab(t)
  const scope = ['rattan:claim:disputes']
  const rpc = await authorize({}, scope)
  const list = async () => (await rpc('tools/list', {})).tools.map(tool => tool.name)
  const read = () => rpc('tools/call', { name: 'rattan.claim.disputes', arguments: { data: {} } })
  const policy = autonomousPolicy()
  policy.rules = [{ id: 'ordinary', class: 'standard', do: 'autonomous' }]
  await state.adopt(policy)
  assert.deepEqual(await list(), [])
  assert.equal(code(await read()), 'policy_unset')
  policy.rules.push({ id: 'private', class: 'sensitive', do: 'blocked' })
  await state.adopt(policy)
  assert.deepEqual(await list(), ['rattan.claim.disputes'])
  assert.equal(code(await read()), 'policy_blocked')
  await state.adopt(autonomousPolicy())
  const pause = paused => state.send('/agents/api/pause', { paused }, { cookie: state.cookie })
  assert.equal((await pause(true)).ok, true)
  assert.deepEqual(await list(), [])
  assert.equal(code(await read()), 'agents_paused')
  assert.equal((await pause(false)).ok, true)
  assert.deepEqual((await read()).structuredContent.result.disputes, [])
  await state.adopt(autonomousPolicy(), { revoked: { agents: [], consents: ['consent'] } })
  assert.equal((await rpc('tools/list', {})).status, 401)
  assert.equal(code(await read()), 401)
})
