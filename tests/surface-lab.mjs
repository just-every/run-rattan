import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { autonomousPolicy } from './agent-signing.mjs'
import { companyStore, computers } from './computer.mjs'
import { origin } from './close.mjs'

export const bytes = readFileSync(new URL('../agent-surface.json', import.meta.url), 'utf8')
export const surface = JSON.parse(bytes)
export const tools = new Map(surface.tools.map(tool => [tool.name, tool]))
export const pairs = surface.rattan_company_scopes
const { grants } = surface.discovery
assert.equal(grants.primaryRequired, true)
assert.deepEqual(grants.rosterAdmin, { allOfByTool: '#/rattan_company_scopes', sameBearer: true })
export const primaries = [...new Set(surface.tools.map(tool => tool.scope))]
export const code = reply => reply._meta?.['com.runeditrun/error']?.code ?? reply.status

// Compare both directions, including negative space (unlisted operations).
// Never consult the product filter to predict the signed response.
export async function compareList(rpc, roles, grants) {
  const { tools: actual, cacheScope } = await rpc('tools/list', {})
  assert.equal(cacheScope, 'private')
  const allowed = roles.concat('sponsor')
  const expected = surface.tools.filter(tool => {
    if (!grants.includes(tool.scope)) return false
    if (!roles.includes('owner') && grants.includes(pairs[tool.name]?.[1])) return roles.includes('rosterAdmin')
    return tool.visibleTo.some(role => role !== 'rosterAdmin' && allowed.includes(role))
  })
  const metadata = actual.map(({ name, description, annotations, _meta, inputSchema }) => {
    const readOnly = annotations.readOnlyHint
    const required = inputSchema.required ?? []
    assert.equal(required.includes('idempotency_key'), !readOnly, name)
    if (!readOnly) assert.deepEqual(required.slice().sort(), ['data', 'idempotency_key', 'revision'], name)
    return { name, description, readOnly, scope: _meta['com.runeditrun/scope'],
      classes: _meta['com.runeditrun/classes'], clauses: _meta['com.runeditrun/clauses'] }
  })
  assert.deepEqual(metadata, expected.map(({ name, description, readOnly, scope, classes, clauses }) =>
    ({ name, description, readOnly, scope, classes, clauses })))
  return actual.map(tool => tool.name)
}

export async function lab(t, actions) {
  const state = await companyStore(t, undefined, actions)
  if (process.env.RATTAN_BUILT_WORKER === '1') t.after(() => assert.equal(state.outboundRequests, 0))
  const metadata = await (await state.send(surface.discovery.metadata)).json()
  assert.equal(metadata.resource, origin + surface.discovery.transport)
  assert.deepEqual(metadata.rattan_company_scopes, pairs)
  const supported = [...primaries, ...Object.values(pairs).map(pair => pair[1])].sort()
  assert.deepEqual(metadata.scopes_supported, supported)
  await state.adopt(autonomousPolicy())
  const { ops, partner, roster } = await computers(state, metadata.rattan_company_scopes)
  const authorize = (who, grants) => state.authorize({ ...who, scope: grants.join(' ') })
  const list = async (who, roles, grants = primaries) => compareList(await authorize(who, grants), roles, grants)
  return { state, ops, partner, roster, supported, list, authorize }
}

// Only the service-binding boundary is synthetic. The Worker processes the plan and evidence.
export function actionSource() {
  const plan = { id: 'follow-up', revision: 'plan-1', partnerId: 'agency', claimId: 'intro-7',
    kind: 'follow_up', disposition: 'allowed', authorityEvidence: 'lab/plan', channel: 'lab',
    purpose: 'Check progress', audience: ['stella@example.test'], proof: 'resolution',
    dueAt: '2099-01-01T00:00:00Z', validUntil: '2099-02-01T00:00:00Z', factIds: [], materialIds: [] }
  const evidence = []
  const requests = []
  return {
    requests,
    async fetch(request) {
      requests.push([request.method, request.url])
      return Response.json({ plan, materials: [], evidence })
    },
    observe(attemptId) {
      evidence.push({ caseId: plan.id, revision: plan.revision, attemptId, id: 'check',
        kind: 'unknown', observedAt: new Date().toISOString(), reference: 'lab/observation' })
    },
  }
}
