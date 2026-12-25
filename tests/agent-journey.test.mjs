import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveArgs } from '../node_modules/@runeditrun/rer/modules/agent-door/conformance/protocol.mjs'
import { origin, post } from './close.mjs'
import { offerFormRevision } from './recipient.mjs'
import { actionSource, code, compareList, lab, pairs, surface, tools } from './surface-lab.mjs'

async function accept({ state, ops, partner, list }, invitation, args) {
  const before = await list(ops.token, ['offerRecipient'])
  assert.deepEqual(before, ['rattan.events.list', 'rattan.partner.read'])
  const url = new URL(invitation.delivery.url)
  const revision = await offerFormRevision(state, ops.cookie, url)
  const form = { revision, termsId: args.data.termsId }
  const respond = cookie => state.request(post(url.pathname + url.search, cookie, form))
  const receipt = () => state.tool('partner.record_acceptance', args, { ...ops.token, scope: 'rattan:partner:read' })
  assert.equal(code(await receipt()), 'invalid_arguments')
  assert.equal((await respond(partner.cookie)).status, 400)
  assert.equal((await respond(ops.cookie)).status, 303)
  const finance = await list(ops.token, ['offerRecipient', 'acceptanceActor', 'finance'])
  assert.ok(finance.includes('rattan.partner.record_acceptance') && finance.includes('rattan.commission.explain'))
  assert.ok(!finance.includes('rattan.claim.record') && !finance.includes('rattan.payout.export'))
}

const roles = { owner: ['owner'], sales: ['sales', 'salesIntake'], recipient: ['offerRecipient', 'acceptanceActor', 'finance'] }

// Try the same well-formed input before the permitted call. Even a narrow
// grant which revealed the ID cannot be used for the next operation.
const insufficient = {
  'report.pipeline': 'rattan:report:read',
  'claim.read_crm': 'rattan:report:pipeline',
  'claim.link_crm': 'rattan:claim:read',
  'claim.resolve': 'rattan:claim:read',
  'commission.reconcile': 'rattan:commission:read',
  'report.run': 'rattan:report:pipeline',
  'commission.explain': 'rattan:report:read',
  'claim.disputes': 'rattan:claim:read',
  'claim.explain': 'rattan:claim:disputes',
  'handoff.assign': 'rattan:handoff:cases',
  'handoff.cases': 'rattan:handoff:manage',
  'payout.prepare': 'rattan:payout:inspect',
  'payout.export': 'rattan:payout:manage',
  'payout.record_receipts': 'rattan:payout:inspect',
}

async function checkBoundary(context, id, name, input) {
  const { state, partner, ops } = context
  const refused = async (who, expected, args = input) => {
    const reply = await state.call('tools/call', { name, arguments: args }, who)
    assert.equal(code(reply), expected, id)
    assert.equal(reply.structuredContent, undefined)
    return reply._meta?.['com.runeditrun/error']
  }
  if (insufficient[id]) await refused({ scope: insufficient[id] }, 403)
  const scope = tools.get(name).scope
  if (id === 'claim.record') await refused({ ...partner.token, scope }, 'forbidden') // milestone
  if (id === 'challenge') {
    // An owner can neither reuse the partner revision nor file the dispute
    // under the current company revision, even with the shared primary.
    await refused({ scope }, 'revision_conflict')
    const { revision } = (await state.tool('workspace.revision')).structuredContent
    const { partnerId, ...data } = input.data
    const error = await refused({ scope }, 'invalid_arguments', { data, revision, idempotency_key: crypto.randomUUID() })
    assert.equal(error.reason, 'Claim outcome not found.')
  }
  if (id === 'submitted') await refused({ ...ops.token, scope }, 'forbidden', {
    ...input, data: { ...input.data, partnerId: 'affiliate', actor: ops.token.email },
  })
  if (id === 'claim.explain') await refused({ ...partner.token, scope }, 'forbidden',
    { data: { ...input.data, partnerId: 'agency' } })
}

async function checkNativeReport({ state, partner }, filters, csv) {
  const url = new URL('/app/report.csv?' + new URLSearchParams(filters), origin)
  const download = cookie => state.request(new Request(url, { headers: { cookie } }))
  assert.equal((await download(partner.cookie)).status, 403)
  const response = await download(state.cookie)
  assert.equal(response.status, 200)
  assert.equal(await response.text(), csv)
}

async function runJourney(t, context, source) {
  const { state, authorize, ops, partner, list } = context
  const actors = { owner: {}, recipient: ops.token, sales: partner.token }
  const outputs = new Map()
  const replay = new Map()
  const result = id => outputs.get(id).result
  for (const { id, tool, args, sponsor, expect } of surface.journey) {
    const { scope, readOnly } = tools.get(tool)
    const input = resolveArgs(args, outputs)
    if (!readOnly) input.idempotency_key = crypto.randomUUID()
    if (id === 'receipt') await accept(context, result('partner.invite'), input)
    if (id === 'membership') {
      const available = await list(partner.token, roles.sales)
      assert.ok(available.includes('rattan.claim.record') && available.includes('rattan.claim.record_dispute'))
      assert.ok(!available.includes('rattan.report.run') && !available.includes('rattan.claim.read_crm'))
      // All three share the primary. The extra selects the admin route only for record.
      assert.deepEqual(await list(partner.token, roles.sales, ['rattan:claim:manage']),
        ['rattan.claim.draft', 'rattan.claim.record', 'rattan.claim.record_dispute'])
      assert.deepEqual(await list(partner.token, roles.sales, pairs['rattan.claim.record']),
        ['rattan.claim.draft', 'rattan.claim.record_dispute'])
    }
    if (id === 'observation') source.observe(result('handoff.assign').dispatch.attemptId)
    const rpc = await authorize(actors[sponsor], [scope])
    const listed = await compareList(rpc, id === 'offer' ? ['offerRecipient'] : roles[sponsor], [scope])
    assert.ok(listed.includes(tool), id)
    await checkBoundary(context, id, tool, input)
    const call = () => rpc('tools/call', { name: tool, arguments: input })
    const response = await call()
    const error = response._meta?.['com.runeditrun/error']
    assert.ok(response.structuredContent, [id, code(response), error?.reason].join(' '))
    const decision = response._meta['com.runeditrun/decision']
    assert.deepEqual(decision.classes.map(item => item.class), expect.map(item => item.class), id)
    outputs.set(id, response.structuredContent)
    if (id === 'report.export') await checkNativeReport(context, input.data, result(id).csv)
    if (id === 'migration.preview') assert.deepEqual(result(id).issues, [])
    replay.set(id, call)
  }
  assert.deepEqual(new Set(surface.journey.map(step => step.tool)), new Set(tools.keys()))
  t.diagnostic(`${outputs.size} signed steps, ${tools.size} distinct tools`)
  for (const { tool, args } of surface.escalations) {
    const input = resolveArgs(args, outputs, { sponsor: { email: state.env.OWNER_EMAIL } })
    const rpc = await authorize({}, [tools.get(tool).scope])
    const response = await rpc('tools/call', { name: tool, arguments: { ...input, idempotency_key: crypto.randomUUID() } })
    assert.equal(code(response), 'self_escalation', tool)
  }
  return { result, outputs, replay }
}

function checkOutcomes(result) {
  assert.equal(result('receipt').actor, 'ops@example.test')
  assert.equal(result('submitted').recordedBy, 'stella@example.test')
  const [intro] = result('report.pipeline').introductions
  assert.equal(intro.claimId, 'intro-7')
  assert.equal(intro.recordedBySubmitter, true)
  assert.equal(result('currentLink').status, 'unlinked')
  const [row] = result('report.run').cohort.referrals
  assert.deepEqual([row.claimId, row.partnerId, row.outcome, row.firstSaleId, row.firstRefundStatus],
    [intro.claimId, intro.partnerId, 'attributed', 'sale-7', 'partial'])
  assert.deepEqual(result('commission.explain').lines.map(line => line.cents), [2000, -500])
  const challenges = result('claim.disputes')
  assert.equal(challenges.mode, 'live')
  assert.equal(challenges.disputes.length, 1)
  assert.equal(challenges.disputes[0].laterDecisionAt, null)
  assert.doesNotMatch(JSON.stringify(challenges), /@|lab\/challenge|partnerId|customer|cents/i)
  assert.equal(result('claim.explain').sale.id, row.firstSaleId)
  assert.equal(result('claim.explain').disputes[0].evidence, 'lab/challenge')
  const [item] = result('handoff.cases').cases
  assert.deepEqual([item.state, item.attemptState, item.nextTool], ['verify_original', 'unknown', 'rattan.handoff.sync'])
  const prepared = result('payout.export'), current = result('unsettled')
  assert.equal(prepared.outstandingCents, 1500)
  assert.deepEqual([current.status, current.settledCents, current.availableToSubmitCents], ['unknown', 0, 0])
}

test('from signed discovery and native assent to an evidenced outcome on a retained store', async t => {
  const source = actionSource()
  const context = await lab(t, source.fetch)
  const { state, list, partner, ops } = context
  const { result, outputs, replay } = await runJourney(t, context, source)
  checkOutcomes(result)
  assert.equal(code(await replay.get('handoff.assign')()), 'conflict') // one packet, handed out once
  const saved = outputs.get('workspace.read').revision
  const check = async () => {
    await list({}, roles.owner)
    await list(partner.token, roles.sales)
    await list(ops.token, roles.recipient)
    assert.equal((await replay.get('workspace.revision')()).structuredContent.revision, saved)
    assert.deepEqual((await replay.get('payout.export')()).structuredContent, outputs.get('payout.export'))
    assert.equal((await replay.get('claim.explain')()).structuredContent.result.sale.id, 'sale-7')
    const fresh = await state.tool('payout.export', { data: { id: 'march' }, revision: saved,
      idempotency_key: crypto.randomUUID() }, { scope: 'rattan:payout:inspect' })
    assert.equal(fresh.structuredContent.result.status, 'unknown')
    assert.equal(fresh.structuredContent.revision, saved)
    assert.deepEqual(source.requests, Array(3).fill(['GET', 'https://actions.invalid/cases/follow-up']))
  }
  if (process.env.RATTAN_BUILT_WORKER === '1' && process.env.RATTAN_BASE_WORKER) {
    await state.reopen(process.env.RATTAN_BASE_WORKER)
    await check()
    t.diagnostic(`Previous Worker read revision ${saved} and replayed the original statement`)
  }
  await state.reopen()
  await check()

  const ended = await state.tool('partner.set_membership', { revision: saved, idempotency_key: crypto.randomUUID(),
    data: { id: 'affiliate', endedAt: new Date().toISOString(), evidence: 'lab/ended' } }, { scope: 'rattan:partner:manage' })
  assert.equal(ended.structuredContent.revision, saved + 1)
  assert.deepEqual(await list(ops.token, ['offerRecipient']), ['rattan.events.list', 'rattan.partner.read'])
  assert.equal(code(await replay.get('receipt')()), 'forbidden')
})
