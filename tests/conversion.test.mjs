import { savedBook } from './saved.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { autonomousPolicy } from './agent-signing.mjs'
import { computers } from './computer.mjs'
import { example, post } from './close.mjs'
import { adjust, code, cohort, day, journey, lab, march, sale } from './conversion.mjs'

const total = rows => rows.reduce((amount, cents) => amount + cents, 0)
const privateData = /private-|@example\.test|older-account|later-account|unpaid-account/
const reportQuery = '?' + new URLSearchParams(cohort)

test('March introductions turn into first customers, repeats and distinct refund outcomes through April', async t => {
  const { state, read, run, page, beforePosting, revision } = await journey(t)
  const old = await run(march)
  assert.equal(old.cohort, undefined)
  assert.deepEqual([old.totals.claimCount, old.totals.qualifiedCount, old.totals.saleCount], [5, 2, 4])
  const report = await run()
  assert.deepEqual(report.totals, old.totals)
  assert.deepEqual(report.byPartner, old.byPartner)
  assert.equal(report.cutoff, '2026-03-31T23:59:59.999Z')
  const { referrals, coverage, groups, totals, cutoff } = report.cohort
  assert.deepEqual(beforePosting.cohort, report.cohort)
  assert.equal(cutoff, '2026-04-30T23:59:59.999Z')
  assert.deepEqual(totals, {
    referralCount: 5, introductionCount: 4, registrationCount: 1, qualifiedCount: 2, wonCount: 4,
    firstOfferingCount: 3, payingCustomerCount: 2, firstCustomerCount: 2, unresolvedCount: 0,
    partialFirstCustomerRefundCount: 1, fullFirstCustomerRefundCount: 1,
    attributedSaleCount: 5, repeatPaymentCount: 2, partialFirstRefundCount: 1, fullFirstRefundCount: 1,
    partialRefundSaleCount: 2, fullRefundSaleCount: 1, collectedCents: 23500, refundedCents: 11500,
    afterRefundsCents: 12000, netBasisCents: 12000,
  })
  assert.deepEqual(groups.map(g => [g.programme, g.offering, g.partnerId, g.referralCount, g.firstCustomerCount,
    g.firstOfferingCount, g.repeatPaymentCount, g.refundedCents]), [
    ['channel', 'studio', 'alpha', 2, 1, 1, 2, 11000],
    ['channel', 'studio', 'rival', 2, 1, 1, 0, 500],
    ['expansion', 'desk', 'other', 1, 0, 1, 0, 0],
  ])
  assert.deepEqual(referrals.map(r => [r.claimId, r.qualified, r.won, r.outcome, r.firstSaleId, r.firstRefundStatus]), [
    ['intro', true, true, 'attributed', 'first', 'full'],
    ['competing', false, true, 'not_credited', null, null],
    ['second-offer', false, true, 'attributed', 'desk-sale', 'none'],
    ['unpaid', false, true, 'no_collection_observed', null, null],
    ['april-registration', true, false, 'attributed', 'later', 'partial'],
  ])
  assert.deepEqual(referrals[0].payments.map(p => [p.saleId, p.credit, p.refundStatus]), [
    ['first', 'first', 'full'], ['renewal', 'explicit_repeat', 'partial'], ['inherited', 'inherited_repeat', 'none'],
  ])
  assert.deepEqual(referrals.map(r => r.firstCustomer), [true, undefined, false, undefined, true])
  assert.equal(coverage.lateDecisionCount, 4)
  assert.equal(referrals[2].payments[0].firstCustomerSaleId, 'first')
  assert.equal(coverage.completeness, 'unknown')
  assert.deepEqual(coverage.excludedSales.map(s => [s.saleId, s.code]), [['old-sale', 'outside_cohort']])
  assert.equal(coverage.observedSaleCount, totals.attributedSaleCount + coverage.excludedSales.length)
  assert.deepEqual([coverage.lateReferralCount, coverage.lateStageCount, coverage.lateFactCount], [5, 8, 11])
  assert.deepEqual(coverage.exceptions, [])
  assert.doesNotMatch(JSON.stringify(report), /@example\.test|private-account|private-consent|unpaid-account/)

  const earlier = (await run({ ...march, outcomesThrough: march.end })).cohort
  assert.deepEqual([earlier.totals.firstCustomerCount, earlier.totals.repeatPaymentCount,
    earlier.totals.qualifiedCount, earlier.totals.partialFirstRefundCount, earlier.totals.fullFirstRefundCount],
  [1, 1, 1, 1, 0])
  assert.equal(earlier.totals.afterRefundsCents - earlier.totals.netBasisCents, 2000)
  assert.equal(earlier.referrals[2].firstRefundStatus, 'none')
  assert.equal((await run({ ...cohort, outcomesThrough: '2026-05-01' })).cohort.totals.fullFirstRefundCount, 2)

  // Independent raw facts, posted lines, claim milestones and effective recognition on the same revision.
  const book = await savedBook(state.env.DB)
  for (const referral of referrals) {
    const stages = book.extra['claims.milestones'].filter(m => m.claimId === referral.claimId && m.occurredAt <= cutoff)
    assert.deepEqual(referral.milestones.map(m => m.id), stages.map(m => m.id))
    for (const payment of referral.payments) {
      const explanation = await read('commission.explain', { saleId: payment.saleId })
      assert.equal(explanation.firstSaleId, payment.firstSaleId)
      assert.equal(explanation.claim.id, referral.claimId)
      const facts = book.facts.filter(f => f.saleId === payment.saleId && f.occurredAt <= cutoff)
      assert.deepEqual(new Set([payment.saleId, ...payment.adjustments.map(a => a.factId)]), new Set(facts.map(f => f.id)))
      assert.equal(payment.refundedCents, total(facts.filter(f => f.kind === 'refund').map(f => f.cents)))
      assert.equal(payment.netBasisCents, total(explanation.lines.filter(l => l.occurredAt <= cutoff).map(l => l.basis)))
    }
  }
  const csv = (await read('report.export', cohort)).csv
  assert.equal(csv.match(/^"cohort_payment"/gm).length, 5)
  assert.equal(csv.match(/^"cohort_adjustment"/gm).length, 6)
  assert.doesNotMatch(csv, /@example\.test|private-account|private-consent/)
  const download = await page('/app/report.csv' + reportQuery)
  assert.equal(download.status, 200)
  assert.equal(await download.text(), csv)
  const html = await (await page('/app/reports' + reportQuery)).text()
  const firsts = html.match(/data-metric="firstCustomerCount"[^>]*>.*?<strong>(\d+)<\/strong>/)
  assert.equal(Number(firsts?.[1]), totals.firstCustomerCount)
  for (const referral of referrals.filter(r => r.firstSaleId)) {
    const outcome = html.split('<span>' + referral.claimId + '</span><strong>')[1]?.split('</strong>')[0]
    assert.ok(outcome?.includes(referral.firstSaleId + ' · ') && outcome.endsWith(' ' + referral.firstRefundStatus))
  }
  const downloadUrl = html.match(/href="(\/app\/report\.csv\?[^"]+)"/)[1].replaceAll('&amp;', '&')
  assert.equal(await (await page(downloadUrl)).text(), csv)
  assert.doesNotMatch(html, /@example\.test|private-account|private-consent/)
  await state.reopen()
  assert.deepEqual(await run(), report)
  if (process.env.RATTAN_BUILT_WORKER === '1') {
    assert.equal(state.outboundRequests, 0)
    if (process.env.RATTAN_BASE_WORKER) {
      await state.reopen(process.env.RATTAN_BASE_WORKER)
      assert.deepEqual(await run(march), old)
      assert.equal(code(await state.tool('report.run', { data: cohort })), 'invalid_arguments')
      await state.reopen()
      assert.deepEqual(await run(), report)
    }
  }
})

test('Unresolved credit, an evidenced correction, conflicting repeats and a late first collection stay distinct', async t => {
  const { state, run, submit, resolve, collect, read, write, revision } = await lab(t)
  await submit('left', 'alpha', '03-02')
  await submit('right', 'rival', '03-02')
  const first = sale('same', '03-11', 900)
  const renewal = sale('repeat', '03-21', 900)
  const late = sale('earliest', '03-10', 1700)
  const absent = adjust(sale('missing', '03-02', 450), 'pending', '03-14', 100)
  await collect(renewal, first, absent)
  assert.equal((await resolve('same')).claimId, null)
  const tied = (await run()).cohort
  assert.deepEqual([tied.totals.unresolvedCount, tied.totals.firstCustomerCount, tied.totals.collectedCents], [2, 0, 0])
  assert.ok(tied.coverage.excludedSales.every(s => s.code === 'unassigned_first_decision'))
  assert.deepEqual(tied.coverage.exceptions, [{ recordId: 'pending', saleId: 'missing', code: 'unprojected_fact' }])
  await resolve('same', 'left')
  assert.equal((await resolve('repeat')).claimId, 'left')
  await write('commission.reconcile', {})
  assert.deepEqual((await run()).cohort.referrals.map(r => r.payments.length), [2, 0])
  await resolve('same', 'right')
  const corrected = await run()
  // The period still has two individual decisions. The repeat conflicts
  // with the current first-sale entitlement and cannot be counted for either.
  assert.equal(corrected.totals.saleCount, 2)
  assert.deepEqual(corrected.cohort.referrals.map(r => r.payments.length), [0, 1])
  assert.deepEqual(corrected.cohort.coverage.excludedSales.map(r => [r.saleId, r.code]), [['repeat', 'conflicting_repeat']])
  assert.match((await read('commission.explain', { saleId: 'repeat' })).issues[0].reason, /conflicts/)
  await resolve('repeat')
  assert.deepEqual((await run()).cohort.referrals.map(r => r.payments.length), [0, 2])
  const request = { data: { facts: [late] }, revision: revision(), idempotency_key: 'earlier-collection' }
  const original = await state.tool('source.reconcile', request)
  assert.equal(original.structuredContent.revision, revision() + 1)
  assert.deepEqual((await state.tool('source.reconcile', request)).structuredContent, original.structuredContent)
  const result = async () => (await state.tool('report.run', { data: cohort })).structuredContent
  const after = await result()
  assert.equal(after.revision, original.structuredContent.revision)
  assert.equal(after.result.cohort.totals.attributedSaleCount, 0)
  assert.deepEqual(after.result.cohort.coverage.excludedSales.map(s => s.firstSaleId), Array(3).fill('earliest'))
  assert.ok(after.result.cohort.coverage.excludedSales.every(s => s.code === 'missing_or_ambiguous_first_decision'))
  const args = { data: { saleId: late.id, claimId: 'right', evidenceId: 'right' }, revision: after.revision,
    idempotency_key: 'resolve-earlier' }
  assert.equal((await state.tool('claim.resolve', args)).structuredContent.result.claimId, 'right')
  const anchored = (await result()).result.cohort
  assert.deepEqual(anchored.referrals[1].payments.map(p => [p.saleId, p.credit]),
    [['earliest', 'first'], ['same', 'explicit_repeat'], ['repeat', 'explicit_repeat']])
  assert.deepEqual([anchored.totals.firstCustomerCount, anchored.totals.collectedCents], [1, 3500])
})

test('Signed finance sees only its own cohort. Sales, expired access, Pause, revocation and Stop stay enforced', async t => {
  const { state, read, page, write, collect, run } = await journey(t)
  const { rattan_company_scopes: pairs } = await (await state.send('/.well-known/oauth-protected-resource/mcp')).json()
  const { ops, partner } = await computers(state, pairs)
  const scope = 'rattan:report:read'
  const finance = { ...partner.token, scope }
  const data = { ...cohort, partnerId: 'alpha' }
  const denied = /rival|other|desk|competing|second-offer|april-registration|old-sale|older-account|later-return|private-|more-qualification|another-win|firstCustomerSaleId|observedSaleCount|excludedSales/
  const own = await read('report.run', data, finance)
  assert.deepEqual(own.cohort.referrals.map(r => r.claimId), ['intro', 'unpaid'])
  assert.equal(own.cohort.totals.firstCustomerCount, undefined)
  assert.equal(own.cohort.totals.firstOfferingCount, 1)
  assert.equal(own.cohort.totals.refundedCents, 11000)
  assert.equal(own.cohort.referrals[1].outcome, 'not_attributed')
  const inherited = own.cohort.referrals[0].payments[2]
  assert.equal(inherited.credit, 'inherited_repeat')
  const explanation = await read('commission.explain', { partnerId: 'alpha', lineId: inherited.lineIds[0] },
    { ...partner.token, scope: 'rattan:commission:read' })
  assert.equal(explanation.line.saleId, inherited.saleId)
  assert.equal('refundCheck' in own, false)
  const { refundCheck, ...shared } = await read('report.run', data)
  assert.ok(refundCheck)
  assert.equal(refundCheck.refundCount, 1)
  assert.equal(refundCheck.references, 'withheld')
  assert.deepEqual(own, shared)
  const csv = (await read('report.export', data, finance)).csv
  assert.match(csv, /cohort_referral/)
  assert.match(csv, /stage:intro:1/)
  assert.doesNotMatch(JSON.stringify(own), denied)
  assert.doesNotMatch(csv, /rival|other|desk|competing|second-offer|april-registration|old-sale|later-return|more-qualification|another-win/)
  assert.doesNotMatch(csv, privateData)
  assert.doesNotMatch(JSON.stringify(own), privateData)
  await collect(sale('unposted-repeat', '04-23', 700))
  assert.equal((await run()).cohort.totals.repeatPaymentCount, 3)
  assert.deepEqual(await read('report.run', data, finance), own)
  assert.equal((await read('report.export', data, finance)).csv, csv)
  for (const name of ['report.run', 'report.export']) {
    assert.equal(code(await state.tool(name, { data: cohort }, finance)), 'forbidden')
    assert.equal(code(await state.tool(name, { data: { ...data, partnerId: 'rival' } }, finance)), 'forbidden')
    assert.equal(code(await state.tool(name, { data }, { ...ops.token, scope })), 'invalid_arguments')
    assert.equal(code(await state.tool(name, { data }, { ...finance, scope: pairs['rattan.' + name].join(' ') })), 'forbidden')
  }
  for (const path of ['/app/reports', '/app/report.csv']) {
    assert.equal((await page(path + reportQuery, partner.cookie)).status, 403)
    assert.equal((await page(path + reportQuery, '')).status, 303)
  }
  const readOwner = () => state.tool('report.run', { data: cohort }, { scope })
  assert.equal(code(await state.tool('report.run', { data: cohort }, { scope: 'rattan:claim:read' })), 403)
  const blocked = autonomousPolicy()
  blocked.rules.push({ id: 'restrict', class: 'sensitive', do: 'blocked' })
  await state.adopt(blocked)
  assert.equal(code(await readOwner()), 'policy_blocked')
  await state.adopt(autonomousPolicy(), { paused: true })
  assert.equal(code(await readOwner()), 'agents_paused')
  await state.adopt(autonomousPolicy(), { revoked: { agents: [], consents: [finance.consent] } })
  assert.equal(code(await state.tool('report.run', { data }, finance)), 401)
  await state.adopt(autonomousPolicy(), { revoked: { agents: [], consents: [finance.consent] } })
  const renewed = { ...finance, consent: 'renewed' }
  assert.ok((await state.tool('report.run', { data }, renewed)).structuredContent)
  await write('partner.set_membership', { id: 'alpha', endedAt: day('06-01'), evidence: 'end' })
  assert.equal(code(await state.tool('report.run', { data }, finance)), 401)
  assert.equal(code(await state.tool('report.run', { data }, renewed)), 'forbidden')
  assert.ok((await readOwner()).structuredContent)
  await state.roster(null, true)
  assert.equal(code(await readOwner()), 401)
  if (process.env.RATTAN_BUILT_WORKER === '1') assert.equal(state.outboundRequests, 0)
})

test('Inclusive cohort boundaries, prior collections, non-USD refusals and native shadow isolation', async t => {
  const { state, submit, collect, resolve, revision, run, page } = await lab(t)
  for (const data of [{ ...march, outcomesThrough: '2026-03-30' }, { ...cohort, outcomesThrough: '2026-04-31' },
    { outcomesThrough: '2026-04-30' }, { ...cohort, currency: 'EUR' }]) {
    assert.equal(code(await state.tool('report.run', { data })), 'invalid_arguments')
  }
  assert.equal((await page('/app/reports' + reportQuery + '&outcomesThrough=2026-03-01')).status, 400)
  const invalid = { ...sale('foreign', '03-05', 500), currency: 'EUR' }
  const rejected = await state.tool('source.reconcile', { data: { facts: [invalid] }, revision: revision(), idempotency_key: 'foreign' })
  assert.equal(code(rejected), 'invalid_arguments')
  await submit('intro', 'alpha', '03-01')
  await collect(sale('before', '02-01', 500), sale('after', '03-20', 1000),
    { ...sale('simulation', '03-20', 3000), mode: 'test' })
  await resolve('after')
  await resolve('simulation')
  const live = await run()
  assert.equal(live.cohort.referrals[0].outcome, 'prior_collection')
  assert.equal(live.cohort.referrals[0].anchorSaleId, 'before')
  assert.equal(live.cohort.totals.firstOfferingCount, 0)
  assert.doesNotMatch(JSON.stringify(live), /foreign|simulation/)
  assert.equal((await run({ ...cohort, mode: 'test' })).cohort.totals.collectedCents, 3000)
  const close = () => state.request(post('/app/import', state.cookie, { revision: revision(), ...example }))
  assert.equal((await close()).status, 303)
  const read = async mode => (await state.tool('report.run', { data: { ...cohort, mode } })).structuredContent.result
  const shadow = await read('shadow')
  assert.equal(shadow.totals.claimCount, 3)
  assert.equal(shadow.cohort.totals.referralCount, 1)
  assert.equal(shadow.cohort.totals.firstCustomerCount, 1)
  assert.equal(shadow.cohort.totals.partialFirstRefundCount, 1)
  assert.equal(shadow.cohort.totals.afterRefundsCents, 7500)
  assert.equal(shadow.cohort.coverage.unknownReceiptTimeCount, 2)
  assert.deepEqual((await read('live')).cohort, live.cohort)
  assert.equal((await read('test')).cohort.totals.referralCount, 1)
})

test('An earlier purchase in another offering prevents a new customer. Ties and excess refunds reconcile by sale ID', async t => {
  const { submit, collect, resolve, run, read, page } = await lab(t)
  await submit('additional', 'alpha', '03-01')
  const first = sale('sale-a', '03-31', 1000)
  const repeat = sale('sale-b', '03-31', 1200)
  const excess = adjust(first, 'final-return', '04-10', 900)
  await collect(repeat, first, sale('previous-product', '02-20', 100, 'private-account', 'desk'),
    adjust(first, 'partial-return', '04-01', 600), excess, sale('expired', '08-31', 200))
  await resolve('sale-a')
  await resolve('expired')
  const before = (await run({ ...march, outcomesThrough: '2026-04-09T23:59:59.999Z' })).cohort
  assert.equal(before.totals.refundedCents, 600)
  const { totals, referrals, coverage } = (await run({ ...march, outcomesThrough: excess.occurredAt })).cohort
  assert.deepEqual([totals.firstCustomerCount, totals.payingCustomerCount, totals.firstOfferingCount,
    totals.partialFirstCustomerRefundCount, totals.fullFirstCustomerRefundCount], [0, 1, 1, 0, 0])
  assert.deepEqual([totals.collectedCents, totals.refundedCents, totals.netBasisCents], [2200, 1000, 1200])
  assert.equal(coverage.exceptions[0].code, 'refunds_exceed_collection')
  assert.deepEqual(referrals[0].payments.map(p => p.saleId), ['sale-a', 'sale-b'])
  assert.equal(referrals[0].payments[0].firstCustomerSaleId, 'previous-product')
  assert.equal((await read('commission.explain', { saleId: 'sale-b' })).firstSaleId, 'sale-a')
  const throughNow = (await run({ ...march, outcomesThrough: '2099-12-31' })).cohort
  assert.ok(Date.parse(throughNow.cutoff) <= Date.now())
  assert.equal(throughNow.coverage.excludedSales.find(s => s.saleId === 'expired').code, 'outside_renewal_term')
  const august = await (await page('/app/reports?mode=live&start=2026-08-01&end=2026-08-31')).text()
  assert.match(august, /<span>Paid after its earning period<\/span><b>\$0\.00/)
  assert.doesNotMatch(august, /Basis unresolved/)
  assert.deepEqual(throughNow.totals, totals)
})
