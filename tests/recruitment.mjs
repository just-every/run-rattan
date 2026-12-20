import assert from 'node:assert/strict'
import { autonomousPolicy } from './agent-signing.mjs'
import { companyStore } from './computer.mjs'
import { post } from './close.mjs'
import { offerFormRevision, prepareOffer } from './recipient.mjs'

export const operation = 'report.recruitment'
export const reader = { scope: 'rattan:report:recruitment', consent: 'read-invitations',
  act: { sub: 'recruitment-reader', name: 'Partnerships manager', specialist: 'partnerships' } }
export const code = r => r._meta?.['com.runeditrun/error']?.code ?? r.status
export const facts = r => r._meta?.['com.runeditrun/decision']?.classes.map(({ class: risk, facts }) => ({ class: risk, facts }))
export const units = measure => [{ class: 'sensitive', facts: { kind: 'invitation records', measure } }]

export function monday(now) {
  const day = new Date(now)
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7)
  return day.toISOString().slice(0, 10)
}

export async function lab(t) {
  const state = await companyStore(t)
  if (process.env.RATTAN_BUILT_WORKER === '1') t.after(() => assert.equal(state.outboundRequests, 0))
  await state.adopt(autonomousPolicy())
  const { offer, programme, url, revision: initial } = await prepareOffer(state)
  let revision = initial
  const write = async (name, data, who, expected = revision) => {
    const result = await state.tool(name, { data, revision: expected, idempotency_key: crypto.randomUUID() }, who)
    assert.equal(code(result), undefined, name + ' ' + code(result))
    revision = who ? await current() : result.structuredContent.revision
    return result.structuredContent.result
  }
  const current = async () => (await state.tool('workspace.revision')).structuredContent.revision
  const lookup = async id => (await state.tool('partner.read', { data: { inviteId: id } })).structuredContent.result
  const first = (await lookup(offer.id)).source
  const window = { start: monday(first.at) }
  const read = (data = window, who = reader, expected) => state.tool(operation,
    expected === undefined ? { data } : { data, revision: expected }, who)
  const report = async data => {
    const reply = await read(data)
    assert.equal(code(reply), undefined)
    assert.equal(reply.structuredContent.revision, revision)
    const { result } = reply.structuredContent
    assert.deepEqual(facts(reply), units(result.offers.length))
    assert.doesNotMatch(JSON.stringify(reply), /@|native-session|partner\/invitations|private-|rateBps|Cents|bounty|commission|customer|disclosure/i)
    return result
  }
  const accept = async (person, address, termsId) => {
    const version = await offerFormRevision(state, person.cookie, address)
    const path = new URL(address)
    const response = await state.request(post(path.pathname + path.search, person.cookie, { termsId, revision: version }))
    assert.equal(response.status, 303)
    revision = await current()
  }
  const pending = () => write('partner.invite', { ...offer, id: 'pending', partnerId: 'iris',
    name: 'private-name', email: 'iris@example.test' })
  return { state, write, current, lookup, read, report, accept, pending, offer, programme, url, first, window }
}
