import assert from 'node:assert/strict'
import { test } from 'node:test'
import { operatorPolicyRefs } from '../src/modules/agent-door/operator-people.ts'
import { rosterRetirementStatements } from '../src/modules/business-settings/retire.ts'
import { seconds } from './agent-signing.mjs'
import { post } from './close.mjs'
import { facts } from './recruitment.mjs'
import { inspector, lab, operation, reader, refused } from './disputes.mjs'

const name = 'rattan.' + operation
const saleId = 'payment-408'

test('The current signed owner needs a discovery grant. A signed roster admin needs the exact pair and no partner role', async t => {
  const { state, staff, metadata, collect, resolve, dispute, read, page, explain, offer, write, claimId, snapshot } = await lab(t)
  const pairs = metadata.rattan_company_scopes
  const pair = pairs[name]
  assert.deepEqual(pair, [reader.scope, 'rattan:company:claim.disputes'])
  assert.ok(pair.every(scope => metadata.scopes_supported.includes(scope)))
  const listed = async who => (await state.call('tools/list', {}, who)).tools.map(tool => tool.name)
  const { tools } = await state.call('tools/list', {}, reader)
  assert.deepEqual(tools.map(tool => tool.name), [name])
  assert.deepEqual(tools[0].annotations, { readOnlyHint: true, destructiveHint: false, openWorldHint: false })
  assert.deepEqual(tools[0]._meta['com.runeditrun/classes'], ['sensitive'])
  assert.equal(tools[0]._meta['com.runeditrun/scope'], reader.scope)
  assert.deepEqual(Object.keys(tools[0].inputSchema.properties.data.properties).sort(), ['limit', 'offset'])
  const prompt = await state.call('prompts/get', { name: 'review_claim' }, reader)
  assert.match(prompt.messages[0].content.text, /rattan\.claim\.disputes.*disputeRef.*rattan\.claim\.explain/)
  const guide = async cookie => state.request(new Request('https://rattan.test/docs/agents', { headers: { cookie } }))
  assert.match(await (await guide(state.cookie)).text(), /rattan\.claim\.disputes/)
  assert.equal((await guide(staff.partner.cookie)).status, 403)
  for (const scope of ['rattan:claim:read rattan:claim:manage', 'rattan:workspace:read rattan:report:read rattan:report:pipeline', pair[1]]) {
    assert.ok(!(await listed({ scope })).includes(name))
    refused(await read({}, { scope }), 403)
  }
  for (const other of ['workspace.read', 'report.pipeline', 'claim.explain', 'claim.resolve', 'claim.record_dispute',
    'claim.record', 'commission.reconcile', 'handoff.assign', 'payout.prepare']) {
    refused(await state.tool(other, {}, reader), 403)
  }
  for (const change of [{ sub: reader.act.sub }, { email: 'ops@example.test' }, { consent: '' }, { business: 'different' }]) {
    refused(await read({}, { ...reader, ...change }), 401)
  }
  await collect(saleId)
  await resolve(saleId)
  const ownerAttempt = await state.request(post('/app/dispute', state.cookie, {
    partnerId: offer.partnerId, revision: (await snapshot()).revision, claimId, saleId, evidence: 'private-note',
  }))
  assert.equal(ownerAttempt.status, 403)
  assert.deepEqual((await page()).result.disputes, [])
  await dispute(saleId)
  const { ops, partner, roster } = staff
  const admin = { ...ops.token, scope: pair.join(' ') }
  refused(await read({}, admin), 'forbidden')
  await roster('admin', 'admin')
  assert.deepEqual(await listed(admin), [name])
  for (const scope of [reader.scope, reader.scope + ' rattan:company:claim.explain']) {
    refused(await read({}, { ...ops.token, scope }), 'forbidden')
  }
  const owner = await page()
  const delegated = await page({}, undefined, admin)
  assert.deepEqual(delegated.result.disputes, owner.result.disputes)
  const { disputeRef } = delegated.result.disputes[0]
  refused(await explain({ disputeRef }, admin), 403)
  refused(await explain({ disputeRef }, { ...admin, scope: inspector.scope + ' ' + pair[1] }), 'forbidden')
  const inspect = { ...ops.token, scope: pairs['rattan.claim.explain'].join(' ') }
  assert.equal((await explain({ disputeRef }, inspect)).structuredContent.result.sale.id, saleId)

  for (const role of ['sales', 'finance']) {
    if (role === 'finance') await write('partner.set_membership', { id: offer.partnerId,
      contacts: [{ email: offer.email, role }], evidence: 'private-change' })
    for (const scope of [reader.scope, pair.join(' ')]) {
      const who = { ...partner.token, scope }
      assert.deepEqual(await listed(who), [])
      const denial = await read({}, who)
      refused(denial, 'forbidden')
      assert.equal(facts(denial), undefined)
    }
    const own = { ...partner.token, scope: inspector.scope }
    refused(await explain({ disputeRef, partnerId: offer.partnerId }, own), 'forbidden')
    const ownSale = await explain({ saleId, partnerId: offer.partnerId }, own)
    assert.equal(ownSale.structuredContent.result.disputes.length, 1)
    assert.equal(ownSale.structuredContent.result.history, undefined)
  }
  await state.roster(null)
  assert.deepEqual((await page()).result.disputes, owner.result.disputes)
  refused(await read({}, admin), 'forbidden')
  await roster('member')
  refused(await read({}, admin), 'forbidden')
  refused(await explain({ disputeRef }, inspect), 'forbidden')
})

test('Retiring the roster identity invalidates both signed operations across a restart and a repeated roster', async t => {
  const { state, staff, collect, resolve, dispute, page } = await lab(t)
  await collect(saleId)
  await resolve(saleId)
  await dispute(saleId)
  await staff.roster()
  const list = await staff.authorize(operation)
  const open = await staff.authorize('claim.explain')
  const [row] = (await list({ data: {} })).structuredContent.result.disputes
  const lookup = { data: { disputeRef: row.disputeRef } }
  assert.equal((await open(lookup)).structuredContent.result.sale.id, saleId)
  const db = state.env.DB
  const refs = await operatorPolicyRefs(db, staff.ops.operator.id)
  await db.batch(await rosterRetirementStatements(db, refs, { erasure_id: crypto.randomUUID() }))
  await state.reopen()
  await staff.roster()
  refused(await list({ data: {} }), 401)
  refused(await open(lookup), 401)
  assert.deepEqual((await page()).result.disputes, [row])
})

test('Signed bearer withdrawal and native revocation each survive restart, with the other manager unaffected', async t => {
  const { state, collect, resolve, dispute, page } = await lab(t)
  await collect(saleId)
  await resolve(saleId)
  await dispute(saleId)
  const credentials = { ...reader, jti: crypto.randomUUID(), exp: seconds() + 300 }
  const invoke = await state.authorize(credentials)
  const original = () => invoke('tools/call', { name, arguments: { data: {} } })
  const rows = (await original()).structuredContent.result.disputes
  assert.equal(rows.length, 1)
  assert.equal((await state.revokeAccess(credentials)).status, 200)
  await state.reopen()
  refused(await original(), 401)
  assert.deepEqual((await page()).result.disputes, rows)
  const path = '/agents/api/agents/' + reader.act.sub + '/revoke'
  assert.equal((await state.send(path, {}, { cookie: state.cookie })).status, 200)
  await state.reopen()
  refused(await state.tool(operation, { data: {} }, reader), 401)
  assert.deepEqual((await page({}, undefined, { scope: reader.scope })).result.disputes, rows)
})
