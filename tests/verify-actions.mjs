// Isolated service edge using the same plan as the seed journey.
export default { async fetch(request, { fixture }) {
  if (request.method !== 'GET' || request.url !== 'https://actions.invalid/cases/follow-up') return new Response(null, { status: 404 })
  const plan = { id: 'follow-up', revision: 'plan-1', partnerId: 'agency', claimId: 'intro-7',
    kind: 'follow_up', disposition: 'allowed', authorityEvidence: 'lab/plan', channel: 'lab',
    purpose: 'Check progress', audience: ['stella@example.test'], proof: 'resolution',
    dueAt: '2099-01-01T00:00:00Z', validUntil: '2099-02-01T00:00:00Z', factIds: [], materialIds: [] }
  return Response.json({ plan, materials: [], evidence: fixture })
} }
