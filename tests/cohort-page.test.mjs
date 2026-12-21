import assert from 'node:assert/strict'
import test from 'node:test'
import { autonomousPolicy } from './agent-signing.mjs'
import { computers } from './computer.mjs'
import { adjust, code, cohort, journey, lab, sale } from './conversion.mjs'
import { withheldClasses } from './policy-evidence.mjs'

const manager = { scope: 'rattan:report:read', consent: 'outcomes',
  act: { sub: 'manager', name: 'Programme manager', specialist: 'partnerships' } }
const bytes = value => Buffer.byteLength(JSON.stringify(value))
const read = (state, data, revision, who = manager) => state.tool('report.run', { data, revision }, who)

async function walk(state, filters, limit, revision) {
  const rows = []
  let offset = 0, first, largest = 0, pages = 0
  do {
    const reply = await read(state, { ...filters, cohortPage: { offset, limit } }, revision)
    assert.equal(code(reply), undefined)
    const { result } = reply.structuredContent
    revision ??= reply.structuredContent.revision
    assert.equal(reply.structuredContent.revision, revision)
    first ??= result
    assert.equal(result.cutoff, first.cutoff)
    assert.equal(result.outcomesThrough, result.cutoff)
    assert.deepEqual(result.totals, first.totals)
    assert.deepEqual(result.coverage, first.coverage)
    assert.equal(result.coverage.completeness, 'unknown')
    assert.equal(result.totalItems, first.totalItems)
    assert.equal(result.offset, rows.length)
    assert.ok(result.items.length <= limit && bytes(result) <= 24576)
    assert.ok(!('claims' in result || 'referrals' in result || 'facts' in result))
    largest = Math.max(largest, bytes(reply))
    pages++
    rows.push(...result.items)
    offset = result.nextOffset
    if (offset !== null) {
      assert.ok(result.items.length > 0)
      assert.equal(offset, rows.length)
    }
  } while (offset !== null)
  assert.equal(rows.length, first.totalItems)
  return { first, rows, pages, largest }
}

test('Signed cohort pages reconcile overlapping offers, wins, repeats, partial refunds and coverage to the complete report', async t => {
  const { state, run, revision, collect } = await journey(t)
  const full = (await run()).cohort
  const { first, rows } = await walk(state, cohort, 2)
  assert.deepEqual(first.totals, full.totals)
  assert.equal(first.totals.payingCustomerCount, 2)
  assert.equal(first.totals.firstOfferingCount, 3)
  assert.equal(first.totals.repeatPaymentCount, 2)
  assert.equal(first.totals.partialRefundSaleCount, 2)
  assert.deepEqual(first.basis, full.basis)
  const of = type => rows.filter(row => row.type === type).map(({ type, ...row }) => row)
  assert.deepEqual(of('group'), full.groups)
  assert.deepEqual(of('excludedSale'), full.coverage.excludedSales)
  assert.equal(first.coverage.excludedSaleCount, 1)
  assert.equal(first.coverage.lateFactCount, full.coverage.lateFactCount)
  assert.equal(of('referral').find(r => r.claimId === 'unpaid').paymentCount, 0)
  assert.deepEqual(of('referral').map(({ paymentCount, milestoneCount, ...row }) => {
    const milestones = of('milestone').filter(m => m.claimId === row.claimId).map(({ claimId, ...m }) => m)
    const payments = of('payment').filter(p => p.claimId === row.claimId).map(({ claimId, adjustmentCount, ...p }) => {
      const adjustments = of('adjustment').filter(a => a.saleId === p.saleId).map(({ claimId, saleId, ...a }) => a)
      assert.equal(adjustments.length, adjustmentCount)
      return { ...p, adjustments }
    })
    assert.equal(payments.length, paymentCount)
    assert.equal(milestones.length, milestoneCount)
    return { ...row, milestones, payments }
  }), full.referrals)
  const scoped = await walk(state, { ...cohort, partnerId: 'alpha' }, 5)
  assert.doesNotMatch(JSON.stringify(scoped), /rival|desk-sale|firstCustomer|private-account|@example.test|old-sale/)
  assert.ok(scoped.rows.some(r => r.type === 'line'))
  const previous = revision()
  await collect(adjust(sale('later', '04-02', 3000, 'later-account'), 'late-return', '04-29', 1000))
  const stale = await read(state, { ...cohort, cohortPage: { offset: 2 } }, previous)
  assert.equal(code(stale), 'revision_conflict')
  assert.equal(stale.structuredContent, undefined)
  assert.doesNotMatch(JSON.stringify(stale), /current_revision|partner records|late-return|refundedCents/)
  const current = await walk(state, cohort, 50)
  assert.equal(current.first.totals.refundedCents, full.totals.refundedCents + 1000)
  assert.deepEqual(current.first.totals, (await run()).cohort.totals)
})

test('Large same-day signed cohort fits bounded replies even with one long milestone history', async t => {
  const { state, submit, stage, revision, collect, resolve } = await lab(t)
  await submit('original', 'alpha', '03-01')
  await stage('original', 'won', '03-02')
  const firstSale = sale('first', '03-03', 10000)
  await collect(firstSale, sale('repeat', '03-10', 5000), adjust(firstSale, 'partial', '04-01', 2500))
  await resolve('first')
  const db = state.env.DB
  const book = JSON.parse((await db.prepare('SELECT body FROM rattan_revisions WHERE revision=?').bind(revision()).first()).body)
  // Expand a synthetic native snapshot in one fixture insert to avoid quadratic revision storage.
  for (let i = 0; i < 1200; i++) {
    book.claims.push({ ...book.claims[0], id: 'same-day-' + i, customer: 'customer-' + i })
  }
  const milestones = book.extra['claims.milestones']
  for (let i = 0; i < 300; i++) milestones.push({ ...milestones[0], id: 'won-' + i })
  book.extra.report = Array.from({ length: 125 }, (_, i) => ({
    id: 'manifest-' + i, type: 'coverage', mode: 'live', source: 'billing', occurredAt: '2026-04-01',
    start: cohort.start, end: cohort.end, evidence: 'private-manifest',
  }))
  await db.prepare('INSERT INTO rattan_revisions (revision, actor, operation, occurred_at, body) VALUES (?,?,?,?,?)')
    .bind(revision() + 1, 'fixture', 'claim.record', '2026-04-01', JSON.stringify(book)).run()
  const data = { ...cohort, end: cohort.start }
  const old = await read(state, data)
  assert.equal(old.structuredContent.result.cohort.referrals.length, 1201)
  const { first, rows, largest, pages } = await walk(state, data, 100)
  assert.deepEqual(first.totals, old.structuredContent.result.cohort.totals)
  assert.equal(first.totals.afterRefundsCents, 12500)
  assert.equal(first.totals.repeatPaymentCount, 1)
  assert.equal(first.totals.partialFirstRefundCount, 1)
  assert.equal(first.coverage.intervalCount, 125)
  assert.equal(rows.filter(r => r.type === 'interval').length, 125)
  assert.equal(rows.filter(r => r.type === 'milestone').length, 301)
  assert.deepEqual(rows.filter(r => r.type === 'referral').map(r => r.claimId), book.claims.map(c => c.id))
  assert.ok(bytes(old) > 500000 && largest < 70000)
  t.diagnostic(JSON.stringify({ fullReplyBytes: bytes(old), largestReplyBytes: largest, pages, items: rows.length,
    referrals: first.totals.referralCount, afterRefundsCents: first.totals.afterRefundsCents }))
  if (process.env.RATTAN_BUILT_WORKER === '1') assert.equal(state.outboundRequests, 0)
})

test('Only signed company report readers can page. Invalid continuations and moving cutoffs fail closed', async t => {
  const { state, submit, revision } = await lab(t)
  await submit('original', 'alpha', '03-01')
  const data = { ...cohort, cohortPage: {} }
  for (const input of [{ ...data, outcomesThrough: undefined }, { ...data, outcomesThrough: '9999-01-01' },
    { ...data, offset: 1 }, ...[null, [], true, { limit: 0 }, { limit: 101 }, { offset: 1 }, { offset: -1 },
      { limit: 1.5 }, { measure: 0 }].map(cohortPage => ({ ...data, cohortPage }))]) {
    assert.equal(code(await read(state, input)), 'invalid_arguments')
  }
  assert.equal(code(await state.tool('report.export', { data }, manager)), 'invalid_arguments')
  assert.equal(code(await read(state, data, '0'.repeat(64))), 'invalid_arguments')
  const beyond = await read(state, { ...data, cohortPage: { offset: 2 } }, revision())
  assert.equal(code(beyond), 'invalid_arguments')
  assert.equal(beyond.structuredContent, undefined)
  assert.equal(code(await read(state, data, undefined, { scope: 'rattan:report:pipeline' })), 403)
  const { rattan_company_scopes: pairs } = await (await state.send('/.well-known/oauth-protected-resource/mcp')).json()
  const { partner, ops } = await computers(state, pairs)
  for (const person of [partner, ops]) {
    const denied = await read(state, { ...data, partnerId: 'alpha' }, undefined, { ...person.token, scope: manager.scope })
    assert.equal(code(denied), 'forbidden')
    assert.equal(denied.structuredContent, undefined)
    assert.doesNotMatch(JSON.stringify(denied), /original|firstCustomer|partner records/)
  }
  const sim = await walk(state, { ...cohort, mode: 'shadow' }, 1, revision())
  assert.match(sim.first.basis.population, /Simulation only/)
  assert.equal(sim.first.totals.referralCount, 0)
})

test('A filtered cohort page costs the full roster and reveals no records when the daily allowance runs out', async t => {
  const { state, submit, revision } = await lab(t)
  await submit('original', 'alpha', '03-01')
  const policy = autonomousPolicy()
  const subject = { class: 'sensitive', agent: manager.act.sub }
  policy.rules.push({ id: 'over', ...subject, do: 'blocked' },
    { id: 'one-read', ...subject, seed: 'rattan', max: 3, max_per_day: 3, do: 'autonomous' })
  await state.adopt(policy)
  const data = { ...cohort, partnerId: 'alpha', cohortPage: { limit: 1 } }
  const first = (await read(state, data)).structuredContent.result
  assert.equal(first.items[0].claimId, 'original')
  assert.equal(first.nextOffset, 1)
  const next = { ...data, cohortPage: { limit: 1, offset: first.nextOffset } }
  for (const [filter, at] of [[next, revision()], [next, revision() - 1], [{ ...next, partnerId: 'absent' }, revision()]]) {
    const reply = await read(state, filter, at)
    assert.equal(code(reply), 'policy_blocked')
    assert.deepEqual(await withheldClasses(state, reply), [{ class: 'sensitive', facts: { measure: 3, kind: 'partner records' } }])
    assert.doesNotMatch(JSON.stringify(reply), /original|alpha|partner records|current_revision|totalItems|referralCount/)
  }
  const usage = await state.env.DB.prepare('SELECT count(*) FROM agent_door_usage WHERE agent=?').bind(manager.act.sub).first('count(*)')
  assert.equal(usage, 1)
})

test('Cohort approval binds the original revision and charges the report roster once even for one row', async t => {
  const { state, submit, revision } = await lab(t)
  await submit('original', 'alpha', '03-01')
  const policy = autonomousPolicy()
  policy.rules.push({ id: 'hold', class: 'sensitive', agent: manager.act.sub, seed: 'rattan', do: 'approval',
    approver: ['role:owner'], wait: 'PT1H' })
  await state.adopt(policy)
  const data = { ...cohort, cohortPage: { limit: 1 } }
  const classes = [{ class: 'sensitive', facts: { measure: 3, kind: 'partner records' } }]
  async function hold() {
    const reply = await read(state, data)
    assert.equal(reply.resultType, 'input_required')
    assert.deepEqual(await withheldClasses(state, reply), classes)
    assert.doesNotMatch(JSON.stringify(reply), /original|alpha|partner records|referralCount/)
    const path = '/agents/api/approvals/' + reply._meta['com.runeditrun/approval'].id
    const owner = { cookie: state.cookie }
    const { approval } = await (await state.send(path, undefined, owner)).json()
    assert.deepEqual(approval.summary.arguments, { data })
    assert.deepEqual(approval.summary.nativeTarget, { kind: 'cohort report revision', id: String(revision()) })
    assert.deepEqual(approval.classes, classes)
    return {
      approve: async () => (await (await state.send(path + '/approve',
        { revision: approval.revision, summary_sha256: approval.summary_sha256 }, owner)).json()).approval,
      resume: (input = data) => state.tool('report.run', { data: input }, manager, undefined, reply.requestState),
    }
  }
  const granted = await hold()
  assert.equal((await granted.approve()).state, 'executed')
  await state.reopen()
  for (let i = 0; i < 2; i++) assert.equal((await granted.resume()).structuredContent.result.items[0].claimId, 'original')
  assert.equal(code(await granted.resume({ ...data, cohortPage: { limit: 2 } })), 'invalid_arguments')
  const pending = await hold()
  await submit('late', 'alpha', '03-02', 'other-account')
  assert.equal((await pending.approve()).code, 'approval_evidence_changed')
  const refused = await granted.resume()
  assert.equal(code(refused), 'approval_evidence_changed')
  assert.equal(refused.structuredContent, undefined)
  assert.doesNotMatch(JSON.stringify(refused), /original|alpha|partner records|referralCount/)
  const usage = await state.env.DB.prepare('SELECT classes FROM agent_door_usage WHERE agent=?').bind(manager.act.sub).all()
  assert.deepEqual(usage.results.map(row => JSON.parse(row.classes)), [classes])
})
