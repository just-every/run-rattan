import { example } from '../tests/close.mjs'

// Only synthetic inputs live here. Names, grants, class expectations and
// mutation requirements come from the same definitions as the Worker.
const from = ($from, pointer) => ({ $from, pointer })
const terms = {
  id: 'agency-v1', programme: 'channel', track: 'agency', offering: 'studio', effectiveAt: '2026-01-01',
  windowDays: 90, holdDays: 0, renewalDays: 0, rateBps: 2000, bounty: 0, minimum: 0,
  precedence: 'introduction', bountyRefund: 'full', eligibleCustomers: 'new', qualification: 'paid-sale',
  payoutSchedule: 'monthly', adjustmentRule: 'carry-forward', promotion: 'Use published facts.',
  disclosure: 'Our agency may earn a commission.',
}
const expiresAt = '2099-01-01T00:00:00Z'
const offer = { id: 'offer', name: 'Lab affiliate', partnerId: 'affiliate', role: 'finance',
  termsId: 'affiliate-v1', email: 'ops@example.test', expiresAt }
const membership = { id: 'agency', name: 'Lab agency', termsId: terms.id, acceptedAt: '2026-02-01T00:00:00Z',
  evidence: 'lab/agreement', contacts: [{ email: 'stella@example.test', role: 'sales' }] }
const account = { customer: 'account-7', offering: terms.offering }
const referral = { ...account, id: 'intro-7', partnerId: membership.id, actor: membership.contacts[0].email,
  kind: 'introduction', occurredAt: '2026-03-02T12:00:00Z' }
const sale = { ...account, kind: 'sale', mode: 'live', id: 'sale-7', saleId: 'sale-7',
  occurredAt: '2026-03-12T12:00:00Z', cents: 10000, evidence: 'lab/collection' }
const refund = { ...sale, kind: 'refund', id: 'refund-7', cents: 2500,
  occurredAt: '2026-03-15T12:00:00Z', evidence: 'lab/refund' }
const march = { start: '2026-03-01', end: '2026-03-31' }
const cohort = { ...march, mode: 'live', outcomesThrough: '2026-04-30' }

function enrolment(step) {
  step('workspace.revision')
  step('draft.save', { id: 'proposal', proposal: 'Compare an agency percentage.' })
  step('draft.read', { id: from('draft.save', '/result/id') })
  step('programme.preview', terms)
  step('programme.publish', terms)
  step('programme.read', { id: terms.id })
  step('programme.publish', { ...terms, track: 'affiliate', id: offer.termsId }, 'affiliateTerms')
  step('partner.invite', offer)
  step('partner.read', { inviteId: offer.id }, 'offer', 'recipient')
  // The named recipient uses the native form between these two reads.
  step('partner.record_acceptance', { inviteId: offer.id, termsId: offer.termsId }, 'receipt', 'recipient')
  step('report.recruitment', { start: '2026-01-01' })
  step('partner.set_membership', membership)
  const settings = { kind: 'settings', brandName: 'Lab', version: 'v1',
    disputeEmail: 'disputes@example.test', statementSharing: 'detail' }
  step('portal.preview', settings)
  step('portal.publish_material', settings)
  step('portal.read_partner_view', { partnerId: offer.partnerId, role: 'finance' }, 'statement', 'recipient')
}

function referrals(step) {
  step('partner.read', { partnerId: membership.id }, 'membership', 'sales')
  step('claim.draft', referral, 'proposal', 'sales')
  step('claim.record', { ...referral, evidence: 'lab/referral' }, 'submitted', 'sales')
  step('report.pipeline', march)
  const claimId = from('report.pipeline', '/result/introductions/0/claimId')
  step('claim.record', { claimId, id: 'qualify', status: 'qualified',
    occurredAt: '2026-03-03T12:00:00Z', evidence: 'lab/qualification' })
  step('claim.read_crm', { claimId })
  step('claim.link_crm', { claimId })
  step('claim.read_crm', { claimId }, 'currentLink')

  const url = 'https://example.test/studio'
  step('tracking.observe', { kind: 'destination', url, evidence: 'lab/destination' })
  step('tracking.issue', { url, partnerId: offer.partnerId, requestId: 'link', expiresAt })
  step('tracking.observe', { kind: 'code', code: 'LAB-10', evidence: 'lab/code' }, 'code')
  step('tracking.map_code', { code: 'LAB-10', id: from('tracking.issue', '/result/id') })
  step('source.configure', { provider: 'stripe', sourceId: 'lab', account: 'acct_lab', mode: 'test',
    prices: [{ priceId: 'price_lab', offering: terms.offering }] })
  step('source.inspect')
  step('source.reconcile', { facts: [sale, refund] })
  const saleId = sale.id
  step('tracking.inspect', { saleId })
  step('claim.resolve', { saleId })
  step('commission.preview', { saleId })
  step('commission.reconcile')
  step('report.run', cohort)
  step('report.export', cohort)
  step('commission.explain', { saleId: from('report.run', '/result/cohort/referrals/0/firstSaleId') })

  step('claim.explain', { saleId, partnerId: membership.id }, 'ownClaim', 'sales')
  step('claim.record_dispute', { saleId, claimId: referral.id, partnerId: membership.id,
    evidence: 'lab/challenge' }, 'challenge', 'sales')
  step('claim.disputes')
  step('claim.explain', { disputeRef: from('claim.disputes', '/result/disputes/0/disputeRef') })
}

function followUp(step) {
  const subject = { caseId: 'follow-up' }
  step('handoff.sync', subject)
  step('handoff.prepare', subject)
  step('handoff.assign', { ...subject, revision: from('handoff.sync', '/result/revision'), attemptId: 'attempt' })
  step('handoff.sync', subject, 'observation')
  step('handoff.record_outcome', { ...subject, evidenceId: from('observation', '/result/evidenceIds/0') })
  step('handoff.cases')

  step('payout.prepare', { id: 'march', partnerId: membership.id, mode: 'live', cutoff: '2026-03-31T23:59:59Z' })
  const id = from('payout.prepare', '/result/id')
  step('payout.export', { id })
  step('payout.record_receipts', { id: 'unknown', batchId: id, status: 'unknown', cents: 0,
    evidence: 'lab/finance', occurredAt: from('payout.export', '/result/statementAt') })
  step('payout.export', { id }, 'unsettled')
}

function history(step) {
  step('claim.reconcile_shadow', example)
  const migrationId = 'history', cutoff = '2026-03-01T00:00:00Z'
  const selection = { migrationId, reconciliationId: 'compare' }
  step('migration.preview', { migrationId, source: 'rewardful', sourceAccount: 'lab', snapshotId: 'snapshot',
    cutoff, currency: 'USD', environment: 'live', snapshotEvidence: 'lab/history', authorityEvidence: 'lab/rights',
    rows: { terms: [{ ...terms, id: 'past', effectiveAt: '2026-01-01T00:00:00Z', campaign_version_id: 'old', evidence: 'lab/terms' }] } })
  step('migration.reconcile', { ...selection, closeEvidence: 'lab/close', periods: [], balances: [], routeChecks: [] })
  step('migration.apply', selection)
  step('migration.activate', { ...selection, cutoff, observedAt: cutoff, cutoffEvidence: 'lab/cutoff',
    futureFundingEvidence: 'lab/funding', funding: [] })
  step('migration.rollback', { migrationId, rollbackCutoff: '2026-03-02T00:00:00Z',
    rollbackEvidence: 'lab/rollback', fundingEvidence: 'lab/funding' })
  step('events.list', { limit: 1 })
  step('workspace.read')
}

export function fixtures(tools) {
  const journey = []
  let previous
  function step(local, data = {}, id = local, sponsor = 'owner') {
    const tool = tools.find(t => t.name === 'rattan.' + local)
    if (!tool) throw Error('Unknown journey tool ' + local)
    const args = local === 'events.list' ? data : { data }
    if (!tool.readOnly) {
      if (previous.sponsor !== sponsor) throw Error('Read the current sponsor revision before ' + id)
      args.revision = from(previous.id, '/revision')
    }
    const expect = tool.classes.map(risk => ({ class: risk }))
    previous = { id, tool: tool.name, sponsor, args, expect }
    if (id === 'offer') previous.discoveryRoles = ['sponsor', 'offerRecipient']
    journey.push(previous)
  }
  enrolment(step)
  referrals(step)
  followUp(step)
  history(step)
  const email = { $sponsor: 'email' }
  const escalation = (local, data) => ({ id: local, tool: 'rattan.' + local,
    args: { data, revision: from('workspace.read', '/revision') } })
  return {
    verification: {
      sponsors: [
        { label: 'owner' },
        { label: 'recipient', email: offer.email, initializer: 'tests/verify-person.mjs' },
        { label: 'sales', email: referral.actor, initializer: 'tests/verify-person.mjs' },
      ],
      journeyRoles: {
        owner: ['sponsor', 'owner'],
        recipient: ['sponsor', 'offerRecipient', 'acceptanceActor', 'finance'],
        sales: ['sponsor', 'sales', 'salesIntake'],
      },
      journey: 'tests/verify-steps.mjs',
      fixtures: { module: 'tests/verify-phases.mjs' },
      network: { module: 'tests/verify-actions.mjs', origins: ['https://actions.invalid'] },
      rpc: { RATTAN_ACTIONS: { origin: 'https://actions.invalid' } },
    },
    journey, witness: { tool: 'rattan.workspace.revision', args: {} },
    escalations: [
      escalation('partner.invite', { ...offer, id: 'self', email }),
      escalation('partner.set_membership', { ...membership, id: 'self', contacts: [{ email, role: 'sales' }] }),
      escalation('migration.apply', { migrationId: email, reconciliationId: 'compare' }),
    ],
  }
}
