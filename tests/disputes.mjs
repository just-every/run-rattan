import assert from 'node:assert/strict'
import { autonomousPolicy } from './agent-signing.mjs'
import { post } from './close.mjs'
import { companyStore, computers } from './computer.mjs'
import { prepareOffer } from './recipient.mjs'
import { code, facts } from './recruitment.mjs'

export const operation = 'claim.disputes'
export const reader = { scope: 'rattan:claim:disputes', consent: 'find-challenges',
  act: { sub: 'returning-manager', name: 'Manager', specialist: 'partnerships' } }
export const inspector = { ...reader, scope: 'rattan:claim:read', consent: 'inspect-claim' }
export const units = measure => [{ class: 'sensitive', facts: { kind: 'partner dispute records', measure } }]
export const baseline = process.env.RATTAN_BUILT_WORKER === '1' && process.env.RATTAN_BASE_WORKER

export function refused(reply, expected) {
  assert.equal(code(reply), expected)
  assert.equal(reply.structuredContent, undefined)
  assert.doesNotMatch(JSON.stringify(reply), /payment-408|agency-7|private-|stella-media|disputeRef|laterDecisionAt/)
}

export async function lab(t, { claimId = 'agency-7', kind = 'introduction' } = {}) {
  const state = await companyStore(t)
  if (process.env.RATTAN_BUILT_WORKER === '1') t.after(() => assert.equal(state.outboundRequests, 0))
  await state.adopt(autonomousPolicy())
  const metadata = await (await state.send('/.well-known/oauth-protected-resource/mcp')).json()
  const staff = await computers(state, metadata.rattan_company_scopes)
  const { partner } = staff
  const { offer, programme } = await prepareOffer(state)
  const { partnerId, email, termsId } = offer
  const snapshot = () => state.env.DB.prepare('SELECT revision, body FROM rattan_revisions ORDER BY revision DESC LIMIT 1').first()
  const write = async (name, data) => {
    const { revision } = (await state.tool('workspace.revision', {}, { scope: 'rattan:workspace:read' })).structuredContent
    const reply = await state.tool(name, { data, revision, idempotency_key: crypto.randomUUID() })
    assert.equal(code(reply), undefined, name + ' ' + code(reply))
    return reply.structuredContent.result
  }
  const join = (id, termsId, email, role) => write('partner.set_membership', {
    id, name: 'private-name-' + id, termsId, acceptedAt: '2026-01-02T00:00:00Z',
    evidence: 'private-agreement', contacts: [{ email, role }],
  })
  await join(partnerId, termsId, email, 'sales')
  const account = { customer: 'private-account', offering: programme.offering }
  await write('claim.record', { ...account, id: claimId, kind, partnerId, actor: email,
    occurredAt: new Date(Date.now() - 86400000).toISOString(), evidence: 'private-note' })
  const collect = async (saleId, mode = 'live') => {
    const sale = { ...account, id: saleId, saleId, mode, kind: 'sale', cents: 10000,
      occurredAt: new Date().toISOString(), evidence: 'private-receipt' }
    await write('source.reconcile', { facts: [sale] })
    return sale
  }
  const resolve = saleId => write('claim.resolve', { saleId })
  const dispute = async (saleId, evidence = 'private-challenge') => {
    const own = await state.tool('claim.explain', { data: { partnerId, saleId } }, { ...partner.token, scope: inspector.scope })
    const { revision } = own.structuredContent
    const response = await state.request(post('/app/dispute', partner.cookie, { partnerId, saleId, claimId, evidence, revision }))
    assert.equal(response.status, 200)
    assert.match(await response.text(), /Dispute recorded/)
  }
  const explain = (data, who = inspector) => state.tool('claim.explain', { data }, who)
  const read = async (data = {}, who = reader, revision, requestState) => {
    const before = await snapshot()
    const reply = await state.tool(operation, { data, revision }, who, undefined, requestState)
    assert.deepEqual(await snapshot(), before)
    if (reply.structuredContent) {
      assert.equal(reply.structuredContent.revision, before.revision)
      assert.deepEqual(facts(reply), units(reply.structuredContent.result.disputes.length))
      assert.doesNotMatch(JSON.stringify(reply),
        /@|https?:|private-|stella|Annual|customer|partnerId|actor|email|evidence"|reason"|cents|commission|payout|balance|credited|resolved/i)
    }
    return reply
  }
  const page = async (data, revision, who) => {
    const reply = await read(data, who, revision)
    assert.equal(code(reply), undefined)
    return reply.structuredContent
  }
  return { state, metadata, staff, offer, programme, join, claimId, collect, resolve, dispute, explain, page, read, write, snapshot }
}
