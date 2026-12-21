import assert from 'node:assert/strict'

export async function beforeStep({ step, outputs, args, request, cookie, origin, fixtures }) {
  if (step.id === 'receipt') {
    const url = new URL(outputs['partner.invite'].result.delivery.url)
    assert.equal(url.origin, origin)
    const offer = await request(url, { headers: { cookie } })
    assert.equal(offer.status, 200)
    const revision = (await offer.text()).match(/name="revision" value="([^"]+)"/)[1]
    const body = new URLSearchParams({ revision, termsId: args.data.termsId }).toString()
    const answer = await request(url, { method: 'POST', body, redirect: 'manual',
      headers: { cookie, origin, 'content-type': 'application/x-www-form-urlencoded' } })
    assert.equal(answer.status, 303)
    await answer.body?.cancel()
  }
  if (step.id === 'observation') {
    fixtures.set('https://actions.invalid', [{ caseId: 'follow-up', revision: 'plan-1',
      attemptId: outputs['handoff.assign'].result.dispatch.attemptId, id: 'check',
      kind: 'unknown', observedAt: new Date().toISOString(), reference: 'lab/observation' }])
  }
}

export async function afterStep({ step, result, email }) {
  if (step.id === 'receipt') assert.equal(result.result.actor, email)
  if (step.id === 'submitted') assert.equal(result.result.recordedBy, email)
  if (step.id === 'claim.explain') assert.equal(result.result.disputes[0].evidence, 'lab/challenge')
  if (step.id === 'unsettled') assert.equal(result.result.status, 'unknown')
}

export default async function verify({ tool }) {
  const reply = await tool('rattan.workspace.revision', {})
  assert.ok(reply.result.structuredContent.revision > 0)
}
