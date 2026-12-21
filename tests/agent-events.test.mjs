import assert from 'node:assert/strict'
import { test } from 'node:test'
import { origin, post } from './close.mjs'
import { prepareOffer, offerFormRevision } from './recipient.mjs'
import { code, lab } from './surface-lab.mjs'
import { managerLab, manager, writer, reader, proposal, save, lookup, page, checkChange, retained } from './change-lab.mjs'

test('A signed manager can find the saved private draft after its last cursor', async t => {
  const state = await managerLab(t)
  const before = await page(state, reader)
  assert.equal(before.events[0].type, 'policy.adopted')
  const saved = (await state.tool('draft.save', save, writer)).structuredContent
  assert.deepEqual(saved, { revision: 1, result: { id: proposal.id } })
  const direct = (await state.tool('draft.read', { data: saved.result }, reader)).structuredContent
  assert.equal(direct.result.proposal, proposal.proposal)
  const native = await state.request(new Request(origin + '/app/drafts', { headers: { cookie: state.cookie } }))
  assert.equal(native.status, 200)
  assert.ok((await native.text()).includes(proposal.proposal))
  const changed = await page(state, reader, before.cursor)
  assert.deepEqual(changed.events.map(event => event.type), ['rattan.draft.save'])
  const [event] = changed.events
  const { operator } = await (await state.account('session', undefined, { cookie: state.cookie })).json()
  checkChange(event, 'draft.save', manager.act, operator)
  assert.doesNotMatch(JSON.stringify(event), /studio-71|trial rate|qualification|@|first-proposal|management/)
  assert.equal(changed.cursor, event.id)
  const open = () => state.tool('draft.read', lookup(event), reader)
  const read = await open()
  assert.deepEqual(read.structuredContent, direct)
  assert.deepEqual(read._meta['com.runeditrun/decision'].classes.map(item => item.facts),
    [{ measure: 1, kind: 'programme draft' }])
  const templates = await state.call('resources/templates/list', {}, reader)
  assert.deepEqual(templates.resourceTemplates, [])
  const resource = await state.call('resources/read', { uri: event.uri }, reader)
  assert.equal(resource.error.data.code, 'capability_not_declared')
  assert.equal(resource.contents, undefined)
  assert.doesNotMatch(JSON.stringify(resource), /studio-71|trial rate|qualification/)
  const hidden = await page(state, { ...manager, scope: 'events:read' }, before.cursor)
  assert.deepEqual(hidden.events, [])
  assert.match(hidden.cursor, /^checkpoint:/)
  assert.equal(code(await state.tool('events.list', {}, writer)), 403)
  assert.equal(code(await state.tool('draft.read', lookup(event), { ...manager, scope: 'rattan:draft:read' })), 'invalid_arguments')
  for (const data of [{ id: { eventUri: event.uri, id: proposal.id } }, { id: { eventUri: event.uri + 'a' } },
    { id: { eventUri: event.uri }, measure: 0 }])
    assert.equal(code(await state.tool('draft.read', { data }, reader)), 'invalid_arguments')
  assert.equal(code(await state.tool('draft.save', { ...save, idempotency_key: 'stale' }, writer)), 'revision_conflict')
  const again = { ...save, revision: 1, idempotency_key: 'same' }
  assert.deepEqual((await state.tool('draft.save', again, writer)).structuredContent, saved)
  const overwrite = { ...again, data: { ...proposal, proposal: 'Overwrite' } }
  assert.equal(code(await state.tool('draft.save', overwrite, writer)), 'idempotency_conflict')
  assert.equal(code(await state.tool('draft.save', { ...overwrite, idempotency_key: 'replace' }, writer)), 'invalid_arguments')
  if (process.env.RATTAN_BUILT_WORKER === '1' && process.env.RATTAN_BASE_WORKER) {
    await state.reopen(process.env.RATTAN_BASE_WORKER)
    assert.deepEqual((await state.tool('draft.read', { data: saved.result }, reader)).structuredContent, direct)
    assert.deepEqual((await page(state, reader, before.cursor)).events, [])
    assert.equal(code(await open()), 'invalid_arguments')
    assert.deepEqual((await state.tool('draft.save', save, writer)).structuredContent, saved)
  }
  await state.reopen()
  assert.deepEqual((await state.tool('draft.save', save, writer)).structuredContent, saved)
  assert.deepEqual(await page(state, reader, before.cursor), changed)
  assert.deepEqual(await page(state, reader, changed.cursor), { events: [], cursor: event.id })
  assert.deepEqual((await open()).structuredContent, direct)
  assert.deepEqual(await retained(state), [event])
})

test('A manager follows a prepared offer, the recipient assents natively, only active sales sees its own submission', async t => {
  const { state, partner, ops } = await lab(t)
  const offers = { ...manager, scope: 'events:read rattan:partner:read' }
  const before = await page(state, offers)
  const { offer, url } = await prepareOffer(state, {}, (name, args) => state.tool(name,
    { ...args, data: { ...args.data, id: 'private/offer@lab.test' } }, { ...manager, scope: 'rattan:partner:manage' }))
  const changed = await page(state, offers, before.cursor)
  const [invitation] = changed.events
  const { operator } = await (await state.account('session', undefined, { cookie: state.cookie })).json()
  checkChange(invitation, 'partner.invite', manager.act, operator)
  assert.doesNotMatch(JSON.stringify(invitation), /private|@|stella|terms-v1|delivery|invitation/i)
  const inspect = async () => (await state.tool('partner.read', lookup(invitation), offers)).structuredContent.result
  const { source, acceptance } = await inspect()
  assert.equal(source.id, 'private/offer@lab.test')
  assert.equal(source.status, 'open')
  assert.equal(acceptance, null)
  if (process.env.RATTAN_BUILT_WORKER === '1' && process.env.RATTAN_BASE_WORKER) {
    await state.reopen(process.env.RATTAN_BASE_WORKER)
    const previous = await state.tool('partner.read', lookup(invitation), offers)
    assert.equal(code(previous), 'invalid_arguments')
    assert.equal(previous.structuredContent, undefined)
    await state.reopen()
    assert.deepEqual((await inspect()).source, source)
  }
  const recipient = { ...partner.token, scope: offers.scope }
  assert.deepEqual((await page(state, recipient, before.cursor)).events, [])
  assert.equal((await state.tool('partner.read', lookup(invitation), recipient)).isError, true)
  const assent = () => state.tool('partner.record_acceptance', { data: { inviteId: source.id, termsId: offer.termsId } }, recipient)
  assert.equal(code(await assent()), 'invalid_arguments')
  const address = new URL(url)
  const form = { termsId: offer.termsId, revision: await offerFormRevision(state, partner.cookie, address) }
  const respond = cookie => state.request(post(address.pathname + address.search, cookie, form))
  assert.equal((await respond(ops.cookie)).status, 400)
  assert.equal((await respond(partner.cookie)).status, 303)
  const receipt = (await assent()).structuredContent.result
  assert.equal(receipt.actor, partner.token.email)
  assert.equal((await inspect()).acceptance.at, receipt.at)
  assert.deepEqual((await retained(state)).map(event => event.type), ['rattan.programme.publish', 'rattan.partner.invite'])

  const partnerId = source.partnerId
  const membership = (await state.tool('partner.read', { data: { partnerId } }, recipient)).structuredContent
  const sales = { ...partner.token, scope: 'rattan:claim:manage events:read' }
  const data = { id: 'intro/71', partnerId, customer: 'private account', offering: 'Annual', kind: 'introduction',
    actor: partner.token.email, occurredAt: new Date().toISOString(), evidence: 'private evidence' }
  const input = { data, revision: membership.revision, idempotency_key: 'submission' }
  const record = () => state.tool('claim.record', input, sales)
  const submitted = (await record()).structuredContent
  assert.equal(submitted.result.id, data.id)
  const changes = () => page(state, sales, changed.cursor)
  const first = await changes()
  checkChange(first.events[0], 'claim.record', partner.token.act, partner.operator)
  assert.doesNotMatch(first.events[0].uri, /private|intro|stella|@|Annual|submission/i)
  assert.doesNotMatch(JSON.stringify(first.events), /private|intro|stella-media|@|Annual|submission/i)
  assert.deepEqual((await record()).structuredContent, submitted)
  assert.deepEqual(await changes(), first)
  const wrongRoute = { ...sales, scope: sales.scope + ' rattan:company:claim.record' }
  assert.deepEqual((await page(state, wrongRoute, changed.cursor)).events, [])
  assert.deepEqual((await page(state, { ...manager, scope: 'events:read rattan:claim:manage' }, changed.cursor)).events, [])
  const revision = (await state.tool('workspace.revision')).structuredContent.revision
  const edit = await state.tool('partner.set_membership', { revision, idempotency_key: 'change-role',
    data: { id: partnerId, contacts: [{ email: partner.token.email, role: 'finance' }], evidence: 'role changed' } })
  assert.equal(edit.structuredContent.revision, revision + 1)
  await state.reopen()
  const hidden = await changes()
  assert.deepEqual(hidden.events, [])
  assert.match(hidden.cursor, /^checkpoint:/)
  assert.deepEqual(await page(state, sales, hidden.cursor), hidden)
  assert.equal(code(await record()), 'forbidden')
})

test('An empty page can advance past hidden changes and resume at the right draft', async t => {
  const state = await managerLab(t)
  const before = await page(state, reader)
  async function append(index, who) {
    const data = { ...proposal, id: 'idea-' + index }
    const saved = await state.tool('draft.save', { revision: index, data, idempotency_key: 'save-' + index }, who)
    assert.equal(saved.structuredContent.revision, index + 1)
  }
  // More than one bounded scan of inaccessible, distinct resources.
  for (let i = 0; i < 32; i++) await append(i, { scope: writer.scope })
  await append(32, writer)
  await append(33, writer)
  const hidden = await page(state, reader, before.cursor)
  assert.deepEqual(hidden.events, [])
  assert.match(hidden.cursor, /^checkpoint:/)
  await state.reopen()
  const one = await page(state, reader, hidden.cursor)
  const two = await page(state, reader, one.cursor)
  assert.notEqual(one.cursor, two.cursor)
  assert.equal(one.cursor, one.events[0].id)
  assert.equal(two.cursor, two.events[0].id)
  const both = await page(state, reader, hidden.cursor, 2)
  assert.deepEqual(both, { events: [...one.events, ...two.events], cursor: two.cursor })
  const ids = []
  for (const event of both.events) {
    const read = await state.tool('draft.read', lookup(event), reader)
    ids.push(read.structuredContent.result.id)
  }
  assert.deepEqual(ids, ['idea-32', 'idea-33'])
  assert.deepEqual(await page(state, reader, two.cursor), { events: [], cursor: two.cursor })
})
