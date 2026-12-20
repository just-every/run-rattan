import assert from 'node:assert/strict'
import { autonomousPolicy } from './agent-signing.mjs'
import { companyStore } from './computer.mjs'
import { origin } from './close.mjs'

export const march = { mode: 'live', start: '2026-03-01', end: '2026-03-31' }
export const cohort = { ...march, outcomesThrough: '2026-04-30' }
export const code = response => response._meta?.['com.runeditrun/error']?.code ?? response.status
export const day = date => '2026-' + date + 'T00:00:00Z'
const evidence = 'private-note@example.test'
const terms = {
  programme: 'channel', track: 'agency', offering: 'studio', effectiveAt: '2026-01-01',
  windowDays: 90, holdDays: 0, renewalDays: 120, rateBps: 2000, bounty: 0, minimum: 0,
  precedence: 'introduction', bountyRefund: 'full', eligibleCustomers: 'any', qualification: 'paid-sale',
  payoutSchedule: 'monthly', adjustmentRule: 'carry-forward', promotion: 'Use published facts.', disclosure: 'Referral fee.',
}
export const sale = (id, date, cents, customer = 'private-account', offering = 'studio') => ({
  id, saleId: id, kind: 'sale', mode: 'live', customer, offering, cents, occurredAt: day(date), evidence,
})
export const adjust = (sale, id, date, cents, kind = 'refund') => ({
  ...sale, id, kind, cents, occurredAt: day(date),
})

export async function lab(t) {
  const state = await companyStore(t)
  await state.adopt(autonomousPolicy())
  let revision = 0
  const write = async (name, data, key = crypto.randomUUID()) => {
    const response = await state.tool(name, { data, revision, idempotency_key: key })
    assert.equal(code(response), undefined, name + ' ' + response._meta?.['com.runeditrun/error']?.reason)
    revision = response.structuredContent.revision
    return response.structuredContent.result
  }
  const read = async (name, data, who) => {
    const response = await state.tool(name, { data }, who)
    assert.equal(code(response), undefined, name)
    if (!who) assert.equal(response.structuredContent.revision, revision)
    return response.structuredContent.result
  }
  const page = (path, cookie = state.cookie) => state.request(new Request(origin + path, { headers: { cookie } }))
  const run = (data = cohort) => read('report.run', data)
  const submit = (id, partnerId, date, customer = 'private-account', kind = 'introduction') =>
    write('claim.record', {
      id, partnerId, kind, customer, occurredAt: day(date), offering: partnerId === 'other' ? 'desk' : 'studio',
      actor: partnerId === 'alpha' ? 'ops@example.test' : partnerId + '@example.test', evidence,
      contactConsent: 'share', contactConsentEvidence: 'private-consent', contactEmail: 'private-person@example.test',
    })
  const stage = (claimId, status, date, id = claimId + '-' + status) =>
    write('claim.record', { id, claimId, status, occurredAt: day(date), evidence })
  const resolve = (saleId, claimId) =>
    write('claim.resolve', { saleId, ...(claimId && { claimId, evidenceId: claimId }) })
  const collect = (...facts) => write('source.reconcile', { facts })
  await write('programme.publish', { ...terms, id: 'studio-v1' })
  await write('programme.publish', { ...terms, id: 'desk-v1', offering: 'desk', programme: 'expansion' })
  for (const id of ['alpha', 'rival', 'other']) {
    await write('partner.set_membership', {
      id, name: id, termsId: id === 'other' ? 'desk-v1' : 'studio-v1', acceptedAt: day('01-10'), evidence,
      contacts: id === 'alpha' ? [{ email: 'ops@example.test', role: 'sales' }, { email: 'stella@example.test', role: 'finance' }]
        : [{ email: id + '@example.test', role: 'sales' }],
    })
  }
  return { state, read, write, run, submit, stage, resolve, collect, page, revision: () => revision }
}

export async function journey(t) {
  const s = await lab(t)
  const { submit, stage, collect, resolve, write } = s
  await submit('older', 'rival', '02-22', 'older-account')
  await submit('intro', 'alpha', '03-01')
  await submit('competing', 'rival', '03-02')
  await submit('second-offer', 'other', '03-02')
  await submit('unpaid', 'alpha', '03-05', 'unpaid-account')
  await submit('april-registration', 'rival', '03-31', 'later-account', 'registration')
  await stage('older', 'qualified', '03-01')
  await stage('intro', 'qualified', '03-02', 'private-qualification')
  await stage('intro', 'qualified', '03-02', 'private-qualification')
  await stage('intro', 'qualified', '03-03', 'more-qualification')
  await stage('april-registration', 'qualified', '04-01')
  for (const id of ['intro', 'competing', 'second-offer', 'unpaid']) await stage(id, 'won', '03-09')
  await stage('intro', 'won', '03-10', 'another-win')
  await stage('unpaid', 'qualified', '05-01')
  const first = sale('first', '03-12', 10000)
  const repeat = sale('renewal', '03-19', 5000)
  const desk = sale('desk-sale', '03-16', 2000, 'private-account', 'desk')
  const later = sale('later', '04-02', 3000, 'later-account')
  const refund = adjust(first, 'part', '03-20', 2500)
  assert.deepEqual((await collect(refund)).pendingFactIds, ['part'])
  await collect(repeat, first, desk, later, sale('old-sale', '03-11', 900, 'older-account'),
    sale('inherited', '04-05', 3500), adjust(desk, 'chargeback', '03-20', 2000, 'dispute'),
    adjust(desk, 'released', '04-03', 2000, 'won'), adjust(repeat, 'repeat-return', '04-09', 1000),
    adjust(later, 'later-return', '04-20', 500), adjust(first, 'rest', '04-30', 7500),
    adjust(later, 'future', '05-01', 2500))
  assert.equal((await collect(first, refund, refund)).added, 0)
  for (const id of ['first', 'renewal', 'desk-sale', 'old-sale', 'later']) await resolve(id)
  const beforePosting = await s.run()
  assert.equal(beforePosting.totals.netCommissionCents, 0)
  await write('commission.reconcile', {})
  assert.deepEqual((await write('commission.reconcile', {})).lines, [])
  return { ...s, beforePosting }
}
