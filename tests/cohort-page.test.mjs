import { savedBook } from './saved.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { autonomousPolicy } from './agent-signing.mjs'
import { computers } from './computer.mjs'
import { adjust, code, cohort, journey, lab, sale } from './conversion.mjs'
import { independentWithdrawals, withdrawal, withheldClasses } from './policy-evidence.mjs'

const manager = { scope: 'rattan:report:read', consent: 'outcomes',
  act: { sub: 'manager', name: 'Programme manager', specialist: 'partnerships' } }
const bytes = value => Buffer.byteLength(JSON.stringify(value))
const read = (state, data, revision, who = manager) => state.tool('report.run', { data, revision }, who)

async function walk(state, filters, limit, revision) {
  const rows = []
  let offset = 0, continuation, first, largest = 0, pages = 0, shortened = 0
  do {
    const reply = await read(state, { ...filters, cohortPage: { offset, limit, continuation } }, revision)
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
    continuation = result.continuation
    offset = result.nextOffset
    assert.equal(typeof continuation, offset === null ? 'undefined' : 'string')
    if (offset !== null) {
      if (result.items.length < limit) shortened++
      assert.ok(result.items.length > 0)
      assert.equal(offset, rows.length)
    }
  } while (offset !== null)
  assert.equal(rows.length, first.totalItems)
  return { first, rows, pages, largest, shortened }
}

function reconcile(first, rows, full) {
  assert.deepEqual(first.totals, full.totals)
  assert.deepEqual(first.basis, full.basis)
  const of = type => rows.filter(row => row.type === type).map(({ type, ...row }) => row)
  assert.deepEqual(of('group'), full.groups)
  assert.deepEqual(of('excludedSale'), full.coverage.excludedSales)
  const { intervals, excludedReferrals, excludedSales, exceptions, ...counts } = full.coverage
  assert.deepEqual(of('interval'), intervals)
  assert.deepEqual(of('excludedReferral'), excludedReferrals)
  assert.deepEqual(of('exception'), exceptions)
  assert.deepEqual(first.coverage, { ...counts, intervalCount: intervals.length, excludedReferralCount: excludedReferrals.length,
    excludedSaleCount: excludedSales.length, exceptionCount: exceptions.length })
  assert.equal(first.coverage.lateFactCount, full.coverage.lateFactCount)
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
}

test('Signed cohort pages reconcile overlapping offers, wins, repeats, partial refunds and coverage to the complete report', async t => {
  const { state, run, revision, collect } = await journey(t)
  const full = (await run()).cohort
  await state.adopt(allowance())
  const { first, rows, pages } = await walk(state, cohort, 2)
  reconcile(first, rows, full)
  assert.equal(first.totals.payingCustomerCount, 2)
  assert.equal(first.totals.firstOfferingCount, 3)
  assert.equal(first.totals.repeatPaymentCount, 2)
  assert.equal(first.totals.partialRefundSaleCount, 2)
  assert.equal(first.coverage.excludedSaleCount, 1)
  assert.equal(rows.find(r => r.type === 'referral' && r.claimId === 'unpaid').paymentCount, 0)
  assert.deepEqual(await measures(state), [3, ...Array(pages - 1).fill(0)])
  await state.adopt(autonomousPolicy())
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
  const book = await savedBook(db)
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
  const old = await state.tool('report.run', { data }, { ...manager, act: { ...manager.act, sub: 'comparison' } })
  assert.equal(old.structuredContent.result.cohort.referrals.length, 1201)
  await state.adopt(allowance())
  const { first, rows, largest, pages, shortened } = await walk(state, data, 100)
  reconcile(first, rows, old.structuredContent.result.cohort)
  assert.ok(shortened > 0)
  assert.deepEqual(await measures(state), [3, ...Array(pages - 1).fill(0)])
  assert.deepEqual(first.totals, old.structuredContent.result.cohort.totals)
  assert.equal(first.totals.afterRefundsCents, 12500)
  assert.equal(first.totals.repeatPaymentCount, 1)
  assert.equal(first.totals.partialFirstRefundCount, 1)
  assert.equal(first.coverage.intervalCount, 125)
  assert.equal(rows.filter(r => r.type === 'interval').length, 125)
  assert.equal(rows.filter(r => r.type === 'milestone').length, 301)
  assert.deepEqual(rows.filter(r => r.type === 'referral').map(r => r.claimId), book.claims.map(c => c.id))
  assert.ok(bytes(old) > 500000 && largest < 70000)
  t.diagnostic(JSON.stringify({ fullReplyBytes: bytes(old), largestReplyBytes: largest, pages, shortened, nextOffset: null, items: rows.length,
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

const units = measure => [{ class: 'sensitive', facts: { measure, kind: 'partner records' } }]
const filtered = { ...cohort, partnerId: 'alpha' }
const data = { ...filtered, cohortPage: { limit: 1 } }
const following = ({ nextOffset, continuation }) => ({ ...data, cohortPage: { limit: 1, offset: nextOffset, continuation } })

function allowance(max = 3) {
  const policy = autonomousPolicy()
  const subject = { class: 'sensitive', agent: manager.act.sub }
  policy.rules.push({ id: 'over', ...subject, do: 'blocked' },
    { id: 'one-read', ...subject, seed: 'rattan', max, max_per_day: 3, do: 'autonomous' })
  return policy
}

async function measures(state) {
  const { results } = await state.env.DB.prepare(`SELECT u.classes, a.row FROM agent_door_usage u
    JOIN agent_door_audit a ON a.id=u.decision_id WHERE u.agent=? ORDER BY a.sequence`).bind(manager.act.sub).all()
  return results.map(({ classes, row }) => {
    const audit = JSON.parse(row)
    assert.equal(audit.outcome, 'done')
    assert.equal(audit.tool, 'rattan.report.run')
    const measure = audit.classes[0].facts.measure
    assert.deepEqual(audit.classes, units(measure))
    assert.deepEqual(JSON.parse(classes), audit.classes)
    return measure
  })
}

function refused(reply, reason) {
  assert.equal(code(reply), reason)
  assert.equal(reply.structuredContent, undefined)
  assert.equal(reply._meta?.['com.runeditrun/receipt'], undefined)
  assert.doesNotMatch(JSON.stringify(reply), /original|alpha|partner records|current_revision|totalItems|referralCount|nextOffset|afterRefundsCents/)
}

async function blocked(state, reply) {
  refused(reply, 'policy_blocked')
  assert.deepEqual(await withheldClasses(state, reply), units(3))
}

test('The original one-item request finishes in two manager calls at the unpaged cost', async t => {
  const { state, submit } = await lab(t)
  await submit('original', 'alpha', '03-01')
  const policy = allowance()
  const other = { ...manager, act: { ...manager.act, sub: 'comparison' }, consent: 'comparison' }
  policy.rules.push(...policy.rules.slice(1).map(rule => ({ ...rule, id: 'compare-' + rule.id, agent: other.act.sub })))
  await state.adopt(policy)
  const unpaged = await read(state, filtered, undefined, other)
  const full = unpaged.structuredContent.result.cohort
  const charge = await state.env.DB.prepare('SELECT classes FROM agent_door_usage WHERE agent=?').bind(other.act.sub).first('classes')
  assert.deepEqual(JSON.parse(charge), units(3))
  const window = Math.floor(Date.now() / 60000)
  const { first, rows, pages } = await walk(state, filtered, 1)
  assert.equal(pages, 2)
  assert.equal(first.nextOffset, 1)
  assert.equal(rows[0].claimId, 'original')
  assert.deepEqual(first.totals, full.totals)
  assert.deepEqual(rows.slice(1), full.groups.map(group => ({ type: 'group', ...group })))
  assert.deepEqual(await measures(state), [3, 0])
  const counter = await state.env.DB.prepare('SELECT window,requests FROM agent_door_agents WHERE id=?').bind(manager.act.sub).first()
  assert.ok(counter.requests === 2 || counter.requests === 1 && counter.window > window)
  await blocked(state, await read(state, data))
  t.diagnostic(JSON.stringify({ managerCalls: pages, measures: [3, 0], unpaged: 3, items: rows.length, nextOffset: null }))
})

test('Two paid reports cannot exchange pages or skip a boundary', async t => {
  const { state, submit, stage, revision } = await lab(t)
  await submit('original', 'alpha', '03-01')
  await stage('original', 'won', '03-02')
  const first = (await read(state, data)).structuredContent.result
  const other = (await read(state, data)).structuredContent.result
  const second = (await read(state, following(first), revision())).structuredContent.result
  const mixed = second.continuation.replace(first.continuation, other.continuation)
  for (const continuation of [mixed, first.continuation + '.' + first.continuation + '.1']) {
    refused(await read(state, { ...data, cohortPage: { limit: 1, offset: 2, continuation } }, revision()), 'revision_conflict')
  }
  const pair = { ...data, cohortPage: { limit: 2 } }
  const { continuation, nextOffset } = (await read(state, pair)).structuredContent.result
  assert.equal(nextOffset, 2)
  refused(await read(state, { ...pair, cohortPage: { limit: 2, offset: 1, continuation } }, revision()), 'invalid_arguments')
  assert.deepEqual(await measures(state), [3, 3, 0, 3])
})

test('One filtered cohort reaches null under the unpaged allowance. Only exact continuations share the charge', async t => {
  const { state, submit, stage, revision, run } = await lab(t)
  await submit('original', 'alpha', '03-01')
  await stage('original', 'won', '03-02')
  const full = (await run(filtered)).cohort
  await state.adopt(allowance(2))
  await blocked(state, await read(state, data))
  assert.deepEqual(await measures(state), [])
  await state.adopt(allowance())
  const starts = await Promise.all([read(state, data), read(state, data)])
  await blocked(state, starts.find(reply => code(reply)))
  const first = starts.find(reply => !code(reply)).structuredContent.result
  assert.equal(first.items[0].claimId, 'original')
  assert.equal(first.nextOffset, 1)
  const next = following(first)
  const bare = { ...data, cohortPage: { limit: 1, offset: 1 } }
  for (const [filter, at = revision(), reader] of [
    [bare], [bare, revision() - 1], [{ ...bare, partnerId: 'absent' }], [data], [filtered],
    [next, revision() - 1], [{ ...next, partnerId: 'rival' }], [{ ...next, mode: 'shadow' }],
    [{ ...next, start: '2026-03-02' }], [{ ...next, end: '2026-03-30' }], [{ ...next, outcomesThrough: '2026-04-29' }],
    ...[{ limit: 2 }, { offset: 2 }, { continuation: crypto.randomUUID() }].map(change =>
      [{ ...next, cohortPage: { ...next.cohortPage, ...change } }]),
    ...[{ consent: 'other' }, { client_id: 'another' }, { scope: manager.scope + ' events:read' }]
      .map(change => [next, revision(), { ...manager, ...change }]),
  ]) await blocked(state, await read(state, filter, at, reader))
  assert.deepEqual(await measures(state), [3])
  await state.reopen()
  const calls = await Promise.all([read(state, next, revision()), read(state, next, revision())])
  const second = calls[0].structuredContent.result
  for (const reply of [...calls, await read(state, next, revision())]) {
    const { continuation, ...result } = reply.structuredContent.result
    const { continuation: ignored, ...expected } = second
    assert.deepEqual(result, expected)
  }
  let page = second
  const rows = [...first.items, ...second.items]
  while (page.nextOffset !== null) {
    assert.equal(page.nextOffset, rows.length)
    page = (await read(state, following(page), revision())).structuredContent.result
    rows.push(...page.items)
  }
  assert.equal(rows.length, first.totalItems)
  assert.deepEqual(rows.map(row => row.type), ['referral', 'milestone', 'group'])
  for (const result of [first, second, page]) {
    assert.equal(result.cutoff, full.cutoff)
    assert.deepEqual(result.totals, full.totals)
    const { intervals, excludedReferrals, ...counts } = full.coverage
    assert.deepEqual(result.coverage, { ...counts, intervalCount: intervals.length, excludedReferralCount: excludedReferrals.length })
  }
  const usage = await measures(state)
  assert.deepEqual(usage, [3, 0, 0, 0, 0])
  t.diagnostic(JSON.stringify({ items: rows.length, nextOffset: page.nextOffset, usage, totals: page.totals, coverage: page.coverage }))
  await blocked(state, await read(state, data))
  await state.adopt(allowance())
  await blocked(state, await read(state, next, revision()))
  assert.deepEqual(await measures(state), usage)
})

test('A paid cohort cannot follow revised data or move to another reader', async t => {
  const { state, submit, revision } = await lab(t)
  await submit('original', 'alpha', '03-01')
  const policy = allowance()
  policy.rules.push({ id: 'other', class: 'sensitive', agent: 'another', do: 'blocked' })
  await state.adopt(policy)
  const next = following((await read(state, data)).structuredContent.result)
  const previous = revision()
  await blocked(state, await read(state, next, previous, { ...manager, act: { ...manager.act, sub: 'another' } }))
  refused(await read(state, next, previous, { ...manager, scope: 'rattan:report:pipeline' }), 403)
  await submit('late', 'alpha', '03-02', 'other-account')
  for (const at of [previous, revision()]) await blocked(state, await read(state, next, at))
  assert.deepEqual(await measures(state), [3])
})

test('Stop and revoked consent or agent prevent even an exact paid continuation', independentWithdrawals(async (t, ending) => {
  const { state, submit, revision } = await lab(t)
  await submit('original', 'alpha', '03-01')
  const policy = allowance()
  await state.adopt(policy)
  const next = following((await read(state, data)).structuredContent.result)
  if (ending === 'stop') await state.roster(null, true)
  else await state.adopt(policy, { revoked: withdrawal(ending, manager) })
  await state.reopen()
  refused(await read(state, next, revision()), 401)
  assert.deepEqual(await measures(state), [3])
}))

test('Cohort approval binds the original revision and charges the report roster once even for one row', async t => {
  const { state, submit, revision } = await lab(t)
  await submit('original', 'alpha', '03-01')
  const policy = autonomousPolicy()
  policy.rules.push({ id: 'hold', class: 'sensitive', agent: manager.act.sub, seed: 'rattan', do: 'approval',
    approver: ['role:owner'], wait: 'PT1H' })
  await state.adopt(policy)
  const data = { ...cohort, cohortPage: { limit: 1 } }
  const classes = [{ class: 'sensitive', facts: { measure: 3, kind: 'partner records' } }]
  async function hold(input = data, at, expected = classes) {
    const reply = await read(state, input, at)
    assert.equal(reply.resultType, 'input_required')
    assert.deepEqual(await withheldClasses(state, reply), expected)
    // The reference for the Business carries the classified facts it must show. The rest of the answer tells the agent no count.
    const { 'com.runeditrun/business-request': reference, ...meta } = reply._meta
    assert.deepEqual(reference.arguments.classes, expected)
    assert.doesNotMatch(JSON.stringify({ ...reply, _meta: meta }), /original|alpha|partner records|referralCount/)
    assert.doesNotMatch(JSON.stringify(reference), /original|alpha|referralCount/)
    const path = '/agents/api/approvals/' + reply._meta['com.runeditrun/approval'].id
    const owner = { cookie: state.cookie }
    const { approval } = await (await state.send(path, undefined, owner)).json()
    assert.deepEqual(approval.summary.arguments, { data: input, ...(at !== undefined && { revision: at }) })
    assert.equal(approval.summary.nativeTarget.kind, 'cohort report revision')
    assert.match(approval.summary.nativeTarget.id, new RegExp('^' + revision() + ':[0-9a-f]{64}$'))
    assert.deepEqual(approval.classes, expected)
    return {
      approve: async () => (await (await state.send(path + '/approve',
        { revision: approval.revision, summary_sha256: approval.summary_sha256 }, owner)).json()).approval,
      resume: (args = input) => state.tool('report.run', { data: args, revision: at }, manager, undefined, reply.requestState),
    }
  }
  const granted = await hold()
  assert.equal((await granted.approve()).state, 'executed')
  await state.reopen()
  for (let i = 0; i < 2; i++) assert.equal((await granted.resume()).structuredContent.result.items[0].claimId, 'original')
  assert.equal(code(await granted.resume({ ...data, cohortPage: { limit: 2 } })), 'invalid_arguments')
  assert.deepEqual(await measures(state), [3])
  const first = (await granted.resume()).structuredContent.result
  const next = await hold({ ...data, cohortPage: following(first).cohortPage }, revision(), units(0))
  assert.equal((await next.approve()).state, 'executed')
  assert.equal((await next.resume()).structuredContent.result.nextOffset, null)
  const pending = await hold()
  await submit('late', 'alpha', '03-02', 'other-account')
  assert.equal((await pending.approve()).code, 'approval_evidence_changed')
  const refused = await granted.resume()
  assert.equal(code(refused), 'approval_evidence_changed')
  assert.equal(refused.structuredContent, undefined)
  assert.doesNotMatch(JSON.stringify(refused), /original|alpha|partner records|referralCount/)
  assert.deepEqual(await measures(state), [3, 0])
})

test('An approved cohort is collected to null after its opening page spends the last of the allowance', async t => {
  const { state, submit, stage, revision } = await lab(t)
  await submit('original', 'alpha', '03-01')
  await stage('original', 'won', '03-02')
  const policy = allowance()
  Object.assign(policy.rules.at(-1), { do: 'approval', approver: ['role:owner'], wait: 'PT1H' })
  await state.adopt(policy)
  const owner = { cookie: state.cookie }
  async function collect(input) {
    const held = await read(state, input, revision())
    assert.equal(held.resultType, 'input_required')
    const path = '/agents/api/approvals/' + held._meta['com.runeditrun/approval'].id
    const { approval } = await (await state.send(path, undefined, owner)).json()
    const decided = await (await state.send(path + '/approve',
      { revision: approval.revision, summary_sha256: approval.summary_sha256 }, owner)).json()
    assert.equal(decided.approval.state, 'executed')
    const poll = () => state.tool('report.run', { data: input, revision: revision() }, manager, undefined, held.requestState)
    const reply = await poll()
    assert.equal(code(reply), undefined)
    assert.deepEqual((await poll()).structuredContent, reply.structuredContent)
    return reply.structuredContent.result
  }
  let page = await collect(data)
  const rows = [...page.items]
  await blocked(state, await read(state, data, revision()))
  while (page.nextOffset !== null) {
    page = await collect(following(page))
    assert.equal(page.offset, rows.length)
    rows.push(...page.items)
  }
  assert.equal(rows.length, page.totalItems)
  assert.deepEqual(await measures(state), [3, 0, 0])
})

test('A reviewed cohort continues when a smaller review rule covers pages with no new partners', async t => {
  const { state, submit, stage, revision } = await lab(t)
  await submit('original', 'alpha', '03-01')
  await stage('original', 'won', '03-02')
  const policy = allowance()
  policy.reviewers = ['role:owner']
  const { max, ...rule } = policy.rules.pop()
  policy.rules.push({ ...rule, do: 'review' }, { ...rule, id: 'small', max: 1, do: 'review' })
  await state.adopt(policy)
  const reviews = new Set()
  let input = data, page
  do {
    const reply = await read(state, input, revision())
    assert.equal(code(reply), undefined)
    reviews.add(reply._meta['com.runeditrun/review'].id)
    page = reply.structuredContent.result
    if (page.nextOffset !== null) input = following(page)
  } while (page.nextOffset !== null)
  assert.equal(reviews.size, page.totalItems)
  assert.deepEqual(await measures(state), [3, 0, 0])
})
