import assert from 'node:assert/strict'
import { autonomousPolicy } from './agent-signing.mjs'
import { companyStore } from './computer.mjs'
import { prepareOffer } from './recipient.mjs'
import { code, facts } from './recruitment.mjs'

export const operation = 'handoff.cases'
export const reader = { scope: 'rattan:handoff:cases', consent: 'case-read',
  act: { sub: 'returning-agent', name: 'Case reader', specialist: 'partnerships' } }
export const units = measure => [{ class: 'sensitive', facts: { kind: 'handoff case records', measure } }]
export const dueAt = '2099-03-01T00:00:00.000Z'
export const baseline = process.env.RATTAN_BUILT_WORKER === '1' && process.env.RATTAN_BASE_WORKER

export async function lab(t) {
  const source = new Map()
  const requests = []
  const state = await companyStore(t, undefined, async request => {
    requests.push(request.url)
    const item = source.get(request.url)
    if (request.method !== 'GET' || !item) return new Response(null, { status: 404 })
    return Response.json(item)
  })
  if (process.env.RATTAN_BUILT_WORKER === '1') t.after(() => assert.equal(state.outboundRequests, 0))
  await state.adopt(autonomousPolicy())
  const { offer, programme } = await prepareOffer(state)
  const { partnerId, termsId, email } = offer
  const current = async () => (await state.tool('workspace.revision')).structuredContent.revision
  const write = async (name, data, who) => {
    const result = await state.tool(name, { data, revision: await current(), idempotency_key: crypto.randomUUID() }, who)
    assert.equal(code(result), undefined, name + ' ' + code(result))
    return result.structuredContent.result
  }
  await write('partner.set_membership', { id: partnerId, name: 'private-agency', termsId,
    acceptedAt: '2026-01-02T00:00:00Z', evidence: 'private-agreement', contacts: [{ email, role: 'sales' }] })
  const claimId = 'private-claim'
  await write('claim.record', { id: claimId, partnerId, actor: email, kind: 'introduction',
    offering: programme.offering, customer: 'private-customer', occurredAt: '2026-03-02T00:00:00Z',
    evidence: 'private-note', contactConsent: 'share', contactEmail: 'prospect@example.test',
    contactName: 'private-contact', contactConsentEvidence: 'private-permission' })

  function action(caseId, fields = {}) {
    const plan = { id: caseId, revision: 'r1', partnerId, claimId, kind: 'introduction', disposition: 'allowed',
      channel: 'private-channel', authorityEvidence: 'private-authority', purpose: 'private-purpose',
      audience: ['prospect@example.test', email], dueAt, validUntil: '2099-04-01T00:00:00Z',
      proof: 'delivery', factIds: [], materialIds: [], ...fields }
    const evidence = []
    source.set('https://actions.invalid/cases/' + caseId, { plan, materials: [], evidence })
    const manage = { scope: 'rattan:handoff:manage' }
    const sync = () => write('handoff.sync', { caseId }, manage)
    const prepare = (who = manage) => write('handoff.prepare', { caseId }, who)
    const assign = attemptId => write('handoff.assign', { caseId, revision: plan.revision, attemptId }, manage)
    const record = evidenceId => write('handoff.record_outcome', { caseId, evidenceId }, manage)
    const observe = (id, kind, fields) => evidence.push({ id, kind, caseId, revision: plan.revision,
      observedAt: new Date().toISOString(), reference: 'https://example.test/private-proof', ...fields })
    const start = async who => { await sync(); return prepare(who) }
    return { plan, sync, prepare, assign, record, observe, start }
  }

  // Check every response against the native book, including failures and resumed reads.
  const snapshot = () => state.env.DB.prepare('SELECT revision, body FROM rattan_revisions ORDER BY revision DESC LIMIT 1').first()
  const read = async (data = {}, who = reader, revision, requestState) => {
    const before = await snapshot()
    const count = requests.length
    const reply = await state.tool(operation, { data, revision }, who, undefined, requestState)
    assert.equal(requests.length, count)
    assert.deepEqual(await snapshot(), before)
    if (reply.structuredContent) {
      assert.equal(reply.structuredContent.revision, before.revision)
      assert.deepEqual(facts(reply), units(reply.structuredContent.result.cases.length))
      assert.doesNotMatch(JSON.stringify(reply),
        /@|https?:|private-|stella|terms-v1|customer|audience|actor|claimId|partnerId|authorityEvidence|reason"|dispatch|assign|batch|cents|commission|bounty/i)
    }
    return reply
  }
  const page = async (data, revision, who) => {
    const response = await read(data, who, revision)
    assert.equal(code(response), undefined)
    return response.structuredContent.result
  }
  return { state, action, write, current, read, page, offer, requests }
}
