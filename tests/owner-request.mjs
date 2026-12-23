// An agent whose every write waits for the owner, the owner's own page and what the paired Business reads for Today.
// RATTAN_BUILT_WORKER=1 runs the emitted Worker.
import assert from 'node:assert/strict'
import { heldPolicy } from './agent-signing.mjs'
import { companyStore } from './computer.mjs'

export const failure = reply => reply._meta?.['com.runeditrun/error']
/** Every class waits for the owner. A rule given here comes first. */
export const askOwner = (...rules) => {
  const policy = heldPolicy()
  return { ...policy, rules: [...rules, ...policy.rules] }
}

export async function asking(t, actions) {
  const s = await companyStore(t, undefined, actions)
  await s.adopt(askOwner())
  let revision = 0
  const owner = async (path, body) => (await s.send('/agents/api/' + path, body, { cookie: s.cookie })).json()

  /** Ask once and check that the held answer carries everything the Business needs to find the request. */
  async function ask(name, data, input = { data, revision, idempotency_key: crypto.randomUUID() }) {
    const held = await s.tool(name, input)
    // A write is found again by its key, a read by the state it was handed.
    const again = () => s.tool(name, input, undefined, undefined, input.idempotency_key ? undefined : held.requestState)
    assert.equal(held.resultType, 'input_required', name + ' ' + JSON.stringify(failure(held)))
    const id = held._meta['com.runeditrun/approval'].id
    const { tool, arguments: request } = held._meta['com.runeditrun/business-request']
    assert.equal(tool, 'native_approval.reference')
    assert.deepEqual([request.id, request.tool, request.business, request.owner, request.installation, request.actor, request.url],
      [id, 'rattan.' + name, 'example-business', 'business-owner', 'rattan-test', 'workflow-agent', 'https://rattan.test/agents/approvals/' + id])
    const view = async () => (await owner('approvals/' + id)).approval
    const answer = async (action, extra) => {
      const { revision, summary_sha256 } = await view()
      return owner(`approvals/${id}/${action}`, { revision, summary_sha256, ...extra })
    }
    return { id, input, request, view, again, today: () => s.today(request),
      yes: () => answer('approve'), no: reason => answer('reject', { reason }) }
  }

  /** The owner reads the request on Today, says yes, and the agent collects the one result. */
  async function agreed(name, data, input) {
    const request = await ask(name, data, input)
    const { state, standing, ask: shown } = await request.today()
    assert.deepEqual([state, standing], ['pending', false], name)
    assert.equal((await request.yes()).approval.state, 'executed', name)
    const reply = await request.again()
    assert.ok(reply.structuredContent, name + ' ' + JSON.stringify(failure(reply)))
    revision = reply.structuredContent.revision ?? revision
    assert.equal((await request.today()).state, 'executed', name)
    return { shown, result: reply.structuredContent.result }
  }
  return { s, ask, agreed, get revision() { return revision } }
}

export const terms = { id: 'agency-v1', programme: 'Agencies', track: 'agency', offering: 'Annual', effectiveAt: '2026-01-01',
  windowDays: 90, holdDays: 10, renewalDays: 364, rateBps: 1000, bounty: 0, minimum: 0, precedence: 'introduction', bountyRefund: 'full',
  eligibleCustomers: 'new', qualification: 'paid-sale', payoutSchedule: 'monthly', adjustmentRule: 'carry-forward',
  promotion: 'Use approved materials.', disclosure: 'We may earn a commission.' }
const partners = [{ id: 'north', name: 'North Agency', email: 'finance@north.example' }, { id: 'south', name: 'South Studio', email: 'finance@south.example' }]
/** Half of the hundred payments come from each partner's customer, one a day from 3 February. */
export const sales = Array.from({ length: 100 }, (_, index) => ({ id: 'pay-' + (index + 1), saleId: 'pay-' + (index + 1), kind: 'sale', mode: 'live',
  customer: index % 2 ? 'Birch Labs' : 'Alder & Voss', offering: 'Annual', cents: (index + 1) * 100,
  occurredAt: new Date(Date.UTC(2026, 1, 3 + index)).toISOString(), evidence: 'bank/' + (index + 1) }))

/** The programme up to the recorded payments, each step with the owner's yes. Returns what the owner read. */
export async function recorded(lab) {
  const shown = { publish: (await lab.agreed('programme.publish', terms)).shown }
  for (const { id, name, email } of partners) shown[id] = (await lab.agreed('partner.set_membership', { id, name, termsId: terms.id,
    acceptedAt: '2026-01-05T00:00:00Z', evidence: 'agreement/' + id, contacts: [{ email, role: 'finance' }, { email: 'sales@' + id + '.example', role: 'sales' }] })).shown
  for (const [partnerId, customer] of [['north', 'Alder & Voss'], ['south', 'Birch Labs']]) shown.claim = (await lab.agreed('claim.record', {
    id: 'intro-' + partnerId, partnerId, actor: `sales@${partnerId}.example`, customer, offering: 'Annual', kind: 'introduction', occurredAt: '2026-01-20T00:00:00Z', evidence: 'crm/' + partnerId })).shown
  shown.sales = (await lab.agreed('source.reconcile', { facts: sales })).shown
  return shown
}
