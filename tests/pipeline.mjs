import assert from 'node:assert/strict'
import { lab as programmeLab, code, facts } from './recruitment.mjs'

export const operation = 'report.pipeline'
export const reader = { scope: 'rattan:report:pipeline', consent: 'pipeline-read',
  act: { sub: 'sales-reader', name: 'Sales', specialist: 'partnerships' } }
export const march = { start: '2026-03-01', end: '2026-03-31' }
export const units = measure => [{ class: 'sensitive', facts: { kind: 'introduction records', measure } }]
export const at = day => '2026-03-' + day + 'T00:00:00.000Z'

export async function lab(t) {
  const { state, programme, offer, write, current } = await programmeLab(t)
  const join = (id, email) => write('partner.set_membership', {
    id, name: 'private-agency', termsId: offer.termsId, acceptedAt: '2026-01-02T00:00:00Z',
    evidence: 'private-agreement', contacts: [{ email, role: 'sales' }],
  })
  await join(offer.partnerId, offer.email)
  await join('iris', 'iris@example.test')
  const claim = (id, day, partnerId = 'iris') => ({
    id, partnerId, actor: partnerId === 'iris' ? 'iris@example.test' : offer.email,
    customer: 'private-account-' + day, offering: programme.offering, kind: 'introduction',
    occurredAt: at(day), evidence: 'private-note', context: 'private-background', contactConsent: 'share',
    contactEmail: 'prospect@example.test', contactName: 'private-contact', contactConsentEvidence: 'private-permission',
  })
  const submit = (id, day, partnerId) => write('claim.record', claim(id, day, partnerId))
  const milestone = (claimId, id, status, day, extra) => write('claim.record', {
    id, claimId, status, occurredAt: at(day), evidence: 'private-evidence', ...extra,
  })
  const read = (data = march, who = reader, revision, requestState) => state.tool(operation,
    revision === undefined ? { data } : { data, revision }, who, undefined, requestState)
  const report = async (data = march, revision) => {
    const reply = await read(data, reader, revision)
    assert.equal(code(reply), undefined)
    const { structuredContent } = reply
    assert.equal(structuredContent.revision, await current())
    assert.deepEqual(facts(reply), units(structuredContent.result.introductions.length))
    assert.doesNotMatch(JSON.stringify(reply),
      /@|https?:|www\.|private-|Annual|agent-door|customer|contact|evidence":|reason":|cents|commission|bounty|saleId|actor|delivery|assigned|cold/i)
    return structuredContent.result
  }
  return { state, offer, programme, write, current, join, claim, submit, milestone, read, report }
}
