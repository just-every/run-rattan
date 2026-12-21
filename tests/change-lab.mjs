import assert from 'node:assert/strict'
import { autonomousPolicy } from './agent-signing.mjs'
import { companyStore } from './computer.mjs'
import { code } from './surface-lab.mjs'

export const manager = { act: { sub: 'manager', name: 'Programme manager', specialist: 'partnerships' }, consent: 'management' }
export const writer = { ...manager, scope: 'rattan:draft:manage' }
export const reader = { ...manager, scope: 'events:read rattan:draft:read' }
export const proposal = { id: 'studio-71', proposal: 'Private trial rate', assumptions: 'Check qualification' }
export const save = { data: proposal, revision: 0, idempotency_key: 'first-proposal' }
export const lookup = event => ({
  data: { [event.type === 'rattan.draft.save' ? 'id' : 'inviteId']: { eventUri: event.uri } },
})

export async function managerLab(t) {
  const state = await companyStore(t)
  if (process.env.RATTAN_BUILT_WORKER === '1') t.after(() => assert.equal(state.outboundRequests, 0))
  await state.adopt(autonomousPolicy())
  return state
}

export async function page(state, who, after, limit = 1) {
  const response = await state.tool('events.list', { after, limit }, who)
  assert.ok(response.structuredContent, String(code(response)))
  return response.structuredContent
}

export function checkChange(event, type, agent, sponsor) {
  assert.deepEqual(Object.keys(event).sort(), ['actor', 'at', 'id', 'type', 'uri'])
  assert.equal(event.type, 'rattan.' + type)
  assert.ok(event.id && Number.isFinite(Date.parse(event.at)))
  assert.equal(event.actor.kind, 'agent')
  assert.deepEqual(event.actor.agent, { id: agent.sub, name: agent.name })
  assert.equal(event.actor.for.id, sponsor.id)
  assert.equal(event.actor.for.name, sponsor.displayName)
  assert.equal(new URL(event.uri).host, 'changes')
}

// Check storage as well as visibility. A filtered phantom would otherwise go unnoticed.
export async function retained(state) {
  const { results } = await state.env.DB.prepare(`SELECT event FROM agent_door_events
    WHERE json_extract(event,'$.type') GLOB 'rattan.*' ORDER BY sequence`).all()
  return results.map(row => JSON.parse(row.event))
}
