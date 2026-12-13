import assert from 'node:assert/strict'
import test from 'node:test'
import { commands } from '../src/rattan/actions/index.ts'
import { emptyBook } from '../src/rattan/model.ts'

const iso = day => `2026-12-${String(day).padStart(2, '0')}T00:00:00.000Z`
const owner = { actor: 'owner@example.test', role: 'owner', now: iso(13), origin: 'https://rattan.example.test' }
const sales = { ...owner, actor: 'sales@example.test', role: 'sales', partnerId: 'agency' }
const caseId = 'intro:/__proto__'
const prepare = (book, ctx = owner) => commands['handoff.prepare'](book, { caseId }, ctx)
const assign = (book, attemptId, ctx = owner, revision = 'r1') =>
  commands['handoff.assign'](book, { caseId, revision, ...(attemptId ? { attemptId } : {}) }, ctx)
const record = (book, evidenceId, ctx = owner) =>
  commands['handoff.record_outcome'](book, { caseId, evidenceId }, ctx)

function fixture(overrides = {}) {
  const book = emptyBook()
  book.terms.push({
    id: 't1', programme: 'Agency', track: 'agency', offering: 'Hosted', effectiveAt: iso(1),
    windowDays: 30, holdDays: 14, renewalDays: 365, rateBps: 2000, bounty: 0, minimum: 5000,
    disclosure: 'The agency may earn a commission.', precedence: 'introduction', bountyRefund: 'full',
  })
  book.partners.push({
    id: 'agency', name: 'Agency', termsId: 't1', acceptedAt: iso(2), evidence: 'terms-acceptance',
    contacts: [{ email: sales.actor, role: 'sales' }],
  })
  book.claims.push({
    id: 'claim', partnerId: 'agency', kind: 'introduction', customer: 'customer', offering: 'Hosted',
    occurredAt: iso(12), evidence: 'partner-introduction', actor: sales.actor, termsId: 't1',
  })
  book.facts.push({
    id: 'sale', saleId: 'sale', kind: 'sale', customer: 'customer', offering: 'Hosted',
    occurredAt: iso(12), cents: 10000, evidence: 'collection-ref', mode: 'live',
  })
  book.extra['actions.plans'] = [{
    id: caseId, revision: 'r1', partnerId: 'agency', kind: 'introduction', disposition: 'allowed',
    channel: 'approved-mail', authorityEvidence: 'policy-readback', purpose: 'Connect known contacts',
    audience: ['customer@example.test', sales.actor], dueAt: iso(15), validUntil: iso(30),
    proof: 'delivery', claimId: 'claim', factIds: ['sale'], materialIds: ['kit-1'], ...overrides,
  }]
  book.extra['actions.materials'] = [{
    id: 'kit-1', termsId: 't1', url: 'https://example.test/partner-kit?version=1',
    facts: ['Hosted includes exports.'], evidence: 'current-kit', validUntil: iso(30),
  }]
  book.extra['actions.evidence'] = []
  return book
}

function evidence(book, id, kind, fields = {}) {
  book.extra['actions.evidence'].push({
    id, caseId, revision: 'r1', kind, observedAt: iso(13), reference: `observed:${id}`, ...fields,
  })
}

const personal = {
  reservedAct: 'attestation', reservedActor: sales.actor, reservedChannel: 'agency-portal',
  reservedStep: 'Confirm permission to share the named contact.',
  reservedReason: 'The relationship holder must attest personally.', reservedEvidence: 'contact-policy',
}

test('prepares an agent-owned case from the in-scope claim, terms, sale and current kit', () => {
  const book = fixture()
  assert.throws(() => prepare(book, sales), /Owner action/)
  assert.throws(() => commands['handoff.prepare'](book, { input: { caseId } }, owner), /Unexpected/)
  const action = prepare(book)
  assert.equal(action.state, 'prepared')
  assert.equal(action.agent, owner.actor)
  assert.equal(action.claim.actor, sales.actor)
  assert.equal(action.facts[0].evidence, 'collection-ref')
  assert.equal(action.terms[0].disclosure, 'The agency may earn a commission.')
  assert.equal(action.materials[0].url, 'https://example.test/partner-kit?version=1')
  action.plan.audience.length = 0
  assert.equal(prepare(book).plan.audience.length, 2)
  book.claims[0].kind = 'registration'
  assert.throws(() => assign(book, 'try-1'), /evidenced claim/)
  assert.equal(book.extra.actions[0].attempts.length, 0)
})

test('skips banned promotion and blocks stale material or changed authority', () => {
  const ban = fixture({ ...personal, kind: 'promotion', disposition: 'banned', reason: 'No community promotion' })
  assert.equal(prepare(ban).state, 'skipped')
  assert.equal(assign(ban).request, undefined)
  assert.equal(assign(ban, 'try-1').dispatch, null)

  const book = fixture({ kind: 'materials' })
  prepare(book)
  book.extra['actions.materials'][0].retired = true
  assert.equal(prepare(book).materials[0].url, null)
  assert.equal(assign(book, 'try-1').state, 'blocked')
  const plan = book.extra['actions.plans'][0]
  plan.disposition = 'blocked'
  plan.reason = 'Current route authorization withdrawn'
  assert.throws(() => assign(book, 'try-1'), /current revision/)
  plan.revision = 'r2'
  assert.equal(prepare(book).reason, plan.reason)
  assert.equal(assign(book, 'try-1', owner, 'r2').dispatch, null)
})

test('requests exactly the reserved contribution and attributes real evidence to its speaker', () => {
  const book = fixture(personal)
  assert.equal(prepare(book).state, 'needs_contribution')
  assert.equal(assign(book, 'try-1').dispatch, null)
  const { request } = assign(book)
  assert.equal(request.actor, sales.actor)
  assert.equal(request.channel, 'agency-portal')
  assert.equal(request.reason, personal.reservedReason)
  assert.equal(assign(book).request, undefined)
  evidence(book, 'wrong-speaker', 'contributed', { actor: owner.actor })
  assert.throws(() => record(book, 'wrong-speaker'), /reserved contribution/)
  evidence(book, 'attestation', 'contributed', { actor: sales.actor })
  for (const ctx of [{ ...sales, partnerId: 'different' }, { ...sales, role: 'finance' }]) {
    assert.throws(() => record(book, 'attestation', ctx), /unavailable/)
  }
  assert.deepEqual(record(book, 'attestation', sales), { caseId, evidenceId: 'attestation', recorded: true })
  record(book, 'attestation')
  assert.equal(prepare(book).observations.length, 1)
  assert.equal(prepare(book).observations[0].recordedBy, sales.actor)
  assert.equal(assign(book, 'try-1').dispatch.kind, 'agent')
  evidence(book, 'ack', 'acknowledged', { actor: sales.actor, attemptId: 'try-1' })
  record(book, 'ack')
  assert.equal(prepare(book).state, 'reserved')
  assert.equal(prepare(book).observations.at(-1).evidence.actor, sales.actor)
  assert.equal(prepare(book).observations.at(-1).recordedBy, owner.actor)
})

test('ambiguous outcomes survive reload and require terminal absence plus a fresh contact check', () => {
  let book = fixture()
  prepare(book)
  assert.equal(assign(book, 'try-1').dispatch.attemptId, 'try-1')
  book = JSON.parse(JSON.stringify(book, (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)))
      : value,
  ))
  assert.equal(assign(book, 'try-1').dispatch, null)
  assert.throws(() => record(book, 'made-up'), /evidence record/)
  evidence(book, 'uncertain', 'unknown', { attemptId: 'try-1' })
  record(book, 'uncertain')
  assert.equal(assign(book, 'try-2').state, 'unknown')
  evidence(book, 'reported-failure', 'failed', { attemptId: 'try-1' })
  record(book, 'reported-failure')
  assert.equal(assign(book, 'try-2').dispatch, null)
  evidence(book, 'other-attempt', 'absent', { attemptId: 'try-2' })
  assert.throws(() => record(book, 'other-attempt'), /occurrence/)
  evidence(book, 'terminal-check', 'absent', { attemptId: 'try-1' })
  record(book, 'terminal-check')
  assert.equal(assign(book, 'try-2').state, 'needs_contact_check')
  evidence(book, 'contact', 'contact_checked', { attemptId: 'try-1', contact: 'clear', validUntil: iso(14) })
  record(book, 'contact')
  assert.equal(assign(book, 'try-1').dispatch, null)
  assert.equal(assign(book, 'try-2').dispatch.attemptId, 'try-2')
  evidence(book, 'wrong-proof', 'verified', { attemptId: 'try-2', proof: 'resolution' })
  assert.throws(() => record(book, 'wrong-proof'), /original attempt/)
  evidence(book, 'submitted', 'submitted', { attemptId: 'try-2' })
  record(book, 'submitted')
  assert.equal(prepare(book).state, 'submitted')
  evidence(book, 'delivered', 'verified', { attemptId: 'try-2', proof: 'delivery' })
  record(book, 'delivered')
  record(book, 'delivered')
  const complete = prepare(book)
  assert.equal(complete.state, 'completed')
  assert.deepEqual(complete.attempts.map(attempt => attempt.state), ['absent', 'verified'])
  assert.equal(complete.observations.filter(row => row.evidence.id === 'delivered').length, 1)
  assert.equal(assign(book, 'try-3').dispatch, null)
})

test('a missed due date requires a current contact check before the first attempt', () => {
  const book = fixture({ dueAt: iso(12) })
  assert.equal(prepare(book).overdue, true)
  assert.equal(assign(book, 'try-1').state, 'needs_contact_check')
  evidence(book, 'contact', 'contact_checked', { contact: 'clear', validUntil: iso(14) })
  record(book, 'contact')
  assert.equal(assign(book, 'try-1', { ...owner, now: iso(14) }).dispatch, null)
  const now = { ...owner, now: iso(15) }
  evidence(book, 'recheck', 'contact_checked', { observedAt: iso(15), contact: 'clear', validUntil: iso(16) })
  record(book, 'recheck', now)
  assert.equal(assign(book, 'try-1', now).dispatch.attemptId, 'try-1')
})

test('new authority cannot reopen an unresolved attempt and readback uses the original revision', () => {
  const book = fixture()
  prepare(book)
  assign(book, 'try-1')
  Object.assign(book.extra['actions.plans'][0], {
    revision: 'r2', disposition: 'blocked', reason: 'Route authorization ended',
  })
  assert.equal(prepare(book).state, 'reserved')
  assert.equal(assign(book, 'try-2', owner, 'r2').dispatch, null)
  evidence(book, 'wrong-revision', 'verified', { attemptId: 'try-1', revision: 'r2', proof: 'delivery' })
  assert.throws(() => record(book, 'wrong-revision'), /original attempt/)
  evidence(book, 'readback', 'verified', { attemptId: 'try-1', proof: 'delivery' })
  record(book, 'readback')
  const action = prepare(book)
  assert.equal(action.state, 'completed')
  assert.equal(action.plan.revision, 'r2')
  assert.equal(action.attempts[0].revision, 'r1')
})

test('provider-reserved action waits for evidence of the actual actor and preserves finance records', () => {
  const book = fixture({
    ...personal, kind: 'settlement_exception', proof: 'finance_resolution', claimId: undefined, batchId: 'batch',
    reservedAct: 'provider_reserved', reservedStep: 'Confirm the unresolved batch at the finance system.',
    reservedReason: 'The finance system reserves confirmation to its named approver.',
  })
  book.lines.push({
    id: 'line', saleId: 'sale', factId: 'sale', partnerId: 'agency', claimId: 'claim', termsId: 't1',
    mode: 'live', basis: 10000, cents: 2000, occurredAt: iso(12), maturesAt: iso(12), reason: '20% share',
  })
  book.batches.push({ id: 'batch', partnerId: 'agency', mode: 'live', lineIds: ['line'], cents: 2000, cutoff: iso(12) })
  assert.equal(prepare(book).batch.cents, 2000)
  const pending = assign(book, 'provider-try')
  assert.equal(pending.state, 'waiting_for_reserved_act')
  assert.equal(pending.dispatch.kind, 'reserved_act')
  assert.equal(pending.dispatch.actor, sales.actor)
  assert.equal(assign(book, 'different-attempt').dispatch, null)
  evidence(book, 'unattributed', 'verified', { attemptId: 'provider-try', proof: 'finance_resolution' })
  assert.throws(() => record(book, 'unattributed'), /original attempt/)
  evidence(book, 'finance-readback', 'verified', {
    attemptId: 'provider-try', proof: 'finance_resolution', actor: sales.actor,
  })
  record(book, 'finance-readback')
  assert.equal(prepare(book).state, 'completed')
  assert.equal(book.receipts.length, 0)
  assert.equal(book.batches[0].cents, 2000)
})
