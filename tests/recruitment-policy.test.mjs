import { withheldClasses, independentWithdrawals, withdrawal } from './policy-evidence.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { autonomousPolicy } from './agent-signing.mjs'
import { computers } from './computer.mjs'
import { origin } from './close.mjs'
import { code, facts, lab, operation, reader, units } from './recruitment.mjs'

function allowance(max, daily, action = 'autonomous') {
  const policy = autonomousPolicy()
  const scope = { class: 'sensitive', agent: reader.act.sub }
  policy.rules.push({ id: 'outside', ...scope, do: 'blocked' },
    { id: 'within', ...scope, seed: 'rattan', max, max_per_day: daily, do: action,
      ...(action === 'approval' ? { approver: ['role:owner'], wait: 'PT1H' } : {}) })
  return policy
}

async function usage(state) {
  const { results } = await state.env.DB.prepare('SELECT classes FROM agent_door_usage WHERE agent=? ORDER BY rowid')
    .bind(reader.act.sub).all()
  return results.map(row => JSON.parse(row.classes))
}

function refused(reply, expected) {
  assert.equal(code(reply), expected)
  assert.equal(reply.structuredContent, undefined)
  assert.doesNotMatch(JSON.stringify(reply), /offer-au|stella-media|terms-v1|iris@example|partner\/invitations/)
}

test('Sensitive limits count the actual offer page before membership, including resends and a short last page', async t => {
  const { state, offer, window, write, pending, read, current, first } = await lab(t)
  await write('partner.invite', { id: offer.id, deliveryStatus: 'failed', evidence: 'private-failure' })
  const again = await write('partner.invite', { ...offer, id: 'again', resendOf: offer.id })
  await pending()
  const revision = await current()
  const unanswered = autonomousPolicy()
  unanswered.rules = [{ id: 'basic', class: 'standard', do: 'autonomous' }]
  await state.adopt(unanswered)
  refused(await read(), 'policy_unset')
  await state.adopt(allowance(2, 3))
  for (const data of [{}, { start: '2026-02-30' }, { start: '2026-02-01T10:00:00+02:00' },
    { start: '2026-02-01', end: '2026-01-31' }, { start: '9999-12-31' }, { ...window, limit: 0 },
    { ...window, limit: 101 }, { ...window, offset: -1 }, { ...window, offset: 0.5 }, { ...window, measure: 1 },
    { ...window, partnerId: offer.partnerId }, { ...window, inviteId: offer.id }]) {
    const invalid = await read(data)
    refused(invalid, 'invalid_arguments')
    assert.equal(facts(invalid), undefined)
  }
  const blocked = await read()
  refused(blocked, 'policy_blocked')
  assert.deepEqual(await withheldClasses(state, blocked), units(3))
  assert.deepEqual(await usage(state), [])
  const none = await read({ start: '2026-01-01', end: new Date(Date.parse(first.at) - 1).toISOString() })
  assert.deepEqual(facts(none), units(0))
  assert.deepEqual(none.structuredContent.result.offers, [])
  assert.deepEqual(none.structuredContent.result.partners, [])
  const firstPage = await read({ ...window, limit: 2 })
  assert.deepEqual(facts(firstPage), units(2))
  const { result } = firstPage.structuredContent
  assert.equal(result.nextOffset, 2)
  assert.deepEqual(result.offers.map(row => row.inviteId), [offer.id, again.invitation.id])
  assert.equal(result.pageTotals.partners, 1)
  assert.doesNotMatch(JSON.stringify(result), /iris|pending/)
  await state.reopen()
  const last = await read({ ...window, offset: result.nextOffset, limit: 2 }, reader, revision)
  assert.deepEqual(facts(last), units(1))
  assert.equal(last.structuredContent.result.nextOffset, null)
  assert.deepEqual(last.structuredContent.result.offers.map(row => row.inviteId), ['pending'])
  assert.doesNotMatch(JSON.stringify(last), /stella|offer-au|again/)
  refused(await read({ ...window, limit: 1 }), 'policy_blocked')
  assert.deepEqual(await usage(state), [units(0), units(2), units(1)])
  assert.equal(await current(), revision)
  await write('partner.invite', { id: 'pending', deliveryStatus: 'unknown', evidence: 'private-proof' })
  refused(await read({ ...window, offset: 2 }, reader, revision), 'revision_conflict')
})

test('Signed discovery requires the separate company read and rechecks the exact admin pair, membership and Stop', async t => {
  const { state, read, window, accept, offer, url, write } = await lab(t)
  const name = 'rattan.' + operation
  const { rattan_company_scopes: pairs } = await (await state.send('/.well-known/oauth-protected-resource/mcp')).json()
  const pair = pairs[name]
  assert.deepEqual(pair, [reader.scope, 'rattan:company:report.recruitment'])
  const listed = async who => (await state.call('tools/list', {}, who)).tools.map(tool => tool.name)
  const { tools } = await state.call('tools/list', {}, reader)
  assert.equal(tools.length, 1)
  assert.equal(tools[0].name, name)
  assert.equal(tools[0].annotations.readOnlyHint, true)
  assert.deepEqual(tools[0]._meta['com.runeditrun/classes'], ['sensitive'])
  assert.deepEqual(tools[0].inputSchema.properties.data.required, ['start'])
  for (const scope of ['rattan:report:read', 'rattan:partner:read rattan:claim:read rattan:workspace:read', pair[1]]) {
    assert.ok(!(await listed({ scope })).includes(name))
    refused(await read(window, { scope }), 403)
  }
  for (const other of ['workspace.read', 'report.run', 'partner.read', 'partner.invite']) {
    refused(await state.tool(other, {}, reader), 403)
  }
  const { ops, partner, authorize, roster } = await computers(state, pairs)
  const admin = { ...ops.token, scope: pair.join(' ') }
  refused(await read(window, admin), 'forbidden')
  await roster('admin', 'admin')
  assert.deepEqual(await listed(admin), [name])
  refused(await read(window, { ...ops.token, scope: reader.scope + ' rattan:company:report.run' }), 'forbidden')
  const delegated = await authorize(operation)
  assert.deepEqual((await delegated({ data: window })).structuredContent.result.offers, (await read()).structuredContent.result.offers)
  await accept(partner, url, offer.termsId)
  for (const scope of [reader.scope, pair.join(' ')]) {
    const who = { ...partner.token, scope }
    assert.deepEqual(await listed(who), [])
    const denied = await read(window, who)
    refused(denied, 'forbidden')
    assert.equal(facts(denied), undefined)
  }
  await write('partner.set_membership', { id: offer.partnerId, contacts: [{ email: offer.email, role: 'finance' }],
    evidence: 'private-role-change' })
  const finance = { ...partner.token, scope: 'rattan:report:read ' + pair.join(' ') }
  assert.deepEqual((await listed(finance)).sort(), ['rattan.report.export', 'rattan.report.run'])
  refused(await read(window, finance), 'forbidden')
  const current = (await read()).structuredContent.result
  assert.equal(current.partners[0].membership.status, 'active')
  assert.equal(current.offers[0].recipientHasOfferedRole, false)
  assert.equal(current.offers[0].status, 'accepted')
  const native = cookie => state.request(new Request(origin + '/docs/agents', { headers: { cookie } }))
  assert.equal((await native(partner.cookie)).status, 403)
  assert.ok((await (await native(state.cookie)).text()).includes(name))
  await roster('member')
  refused(await delegated({ data: window }), 'forbidden')
  await state.roster(null, true)
  await state.reopen()
  refused(await read(), 401)
  refused(await delegated({ data: window }), 401)
})

test('The owner decides each held read. Resume refreshes its records without charging twice or admitting later offers', independentWithdrawals(async (t, ending) => {
  const { state, read, window, write, offer, pending } = await lab(t)
  const policy = allowance(3, 10, 'approval')
  await state.adopt(policy)
  const hold = async () => {
    const reply = await read()
    assert.equal(reply.resultType, 'input_required')
    assert.equal(reply.structuredContent, undefined)
    const path = '/agents/api/approvals/' + reply._meta['com.runeditrun/approval'].id
    const owner = { cookie: state.cookie }
    const { approval } = await (await state.send(path, undefined, owner)).json()
    assert.deepEqual(approval.classes, units(1))
    assert.deepEqual(approval.summary.arguments, { data: window })
    const { revision, summary_sha256 } = approval
    return {
      decide: async action => (await (await state.send(path + '/' + action, { revision, summary_sha256 }, owner)).json()).approval,
      resume: (data = window) => state.tool(operation, { data }, reader, undefined, reply.requestState),
    }
  }
  const denied = await hold()
  assert.equal((await denied.decide('reject')).state, 'rejected')
  refused(await denied.resume(), 'approval_rejected')
  const held = await hold()
  assert.deepEqual(await usage(state), [])
  assert.equal((await held.decide('approve')).state, 'executed')
  assert.deepEqual(await usage(state), [units(1)])
  await state.reopen()
  assert.equal((await held.resume()).structuredContent.result.offers[0].delivery.status, 'prepared')
  await write('partner.invite', { id: offer.id, deliveryStatus: 'failed', evidence: 'private-proof' })
  assert.equal((await held.resume()).structuredContent.result.offers[0].delivery.status, 'failed')
  refused(await held.resume({ ...window, limit: 1 }), 'invalid_arguments')
  const changed = await hold()
  await pending()
  assert.equal((await changed.decide('approve')).code, 'approval_evidence_changed')
  refused(await held.resume(), 'approval_evidence_changed')
  // A newer policy is applied as it stands now: this allowance is already spent.
  await state.adopt(allowance(1, 1))
  refused(await held.resume(), 'policy_blocked')
  await state.adopt(policy, { paused: true })
  refused(await held.resume(), 'agents_paused')
  if (ending !== 'stop') {
    const revoked = withdrawal(ending, reader)
    await state.adopt(policy, { revoked })
    refused(await held.resume(), 401)
    refused(await read(), 401)
  } else {
    await state.adopt(policy)
    await state.roster(null, true)
    refused(await held.resume(), 401)
  }
  assert.deepEqual(await usage(state), [units(1)])
}))
