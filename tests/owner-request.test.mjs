// Every call that needs the owner's yes reaches the owner, in words that need no look at the records.
import assert from 'node:assert/strict'
import test from 'node:test'
import { autonomousPolicy } from './agent-signing.mjs'
import { asking, askOwner, failure, recorded, sales, terms } from './owner-request.mjs'
import { origin, post } from './close.mjs'
import { member } from './recipient.mjs'
import { savedBook } from './saved.mjs'

const usd = cents => 'USD ' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })
const day = at => new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium', timeZone: 'UTC' })
const total = rows => rows.reduce((cents, row) => cents + row.cents, 0)
const ripe = sale => new Date(Date.parse(sale.occurredAt) + terms.holdDays * 86400000).toISOString()
const by = customer =>sales.filter(sale => sale.customer === customer)
const about = what => `Policy amount: ${what} against your company’s limits. Your yes does not charge or pay that sum.`
const note = about('all sales and commissions on record added up, only to check them'), noteOfPayout = about('the whole payout, only to check it')
const evidence = line => assert.match(line, /^Evidence version [0-9a-f]{64}$/)

test('the owner reads the partners, the sums, the sales and the day of each money request on Today', async t => {
  const lab = await asking(t), { agreed } = lab
  const { publish, north, claim, sales: billing } = await recorded(lab)
  assert.equal(publish.title, 'Publish partner terms')
  for (const line of ['Partners earn 10% of what the customer pays, after discounts and refunds and without tax', 'Programme Agencies, in force from 2026-01-01',
    'A partner earns under these terms from their own start, which is recorded for each partner'])
    assert.ok(publish.lines.includes(line), line)
  assert.deepEqual(north, { title: 'Set up, change or end a partner’s agreement and access', subject: 'North Agency',
    text: 'finance@north.example sees earnings and statements\nsales@north.example can submit introductions',
    lines: ['Import an existing agreement and set partner access. No new assent.', 'Terms: agency-v1', 'Agreed on Jan 5, 2026', note] })
  assert.deepEqual(claim, { title: 'Record an introduction or what became of it', lines: [
    'Record referral evidence under existing terms. No new commitment or contact.', 'Partner: South Studio', 'Customer: Birch Labs',
    'Introduced on Jan 20, 2026 for Annual', 'introduction', 'intro-south', note] })
  const list = line => sales.map(line).join('\n'), all = usd(total(sales))
  assert.deepEqual(billing, { title: 'Record sales, refunds and corrected amounts', text: list(sale =>
    `Sale ${sale.id}: ${usd(sale.cents)}, ${sale.customer}, Annual, ${day(sale.occurredAt)}`),
  lines: ['Record what billing already shows. No charge or refund is issued.', `100 sales, ${all} in all`, note] })

  // The code used here is nobody's, so the request says so instead of naming a partner.
  await agreed('tracking.observe', { kind: 'checkout', id: 'checkout-1', saleId: 'pay-1', code: 'SPRING', occurredAt: '2026-02-03T00:00:00Z', evidence: 'shop/1' })
  assert.deepEqual((await agreed('tracking.inspect', { saleId: 'pay-1' })).shown, { title: 'Match sales to the partner who referred them',
    text: 'pay-1: USD 1.00 from Alder & Voss on Feb 3, 2026, no partner found: no eligible source',
    lines: ['Match sales to their recorded checkouts and record who referred them. No credit or reward is posted.', '1 sale, USD 1.00 in all', note] })

  const partner = sale => sale.customer === 'Birch Labs' ? 'South Studio' : 'North Agency'
  assert.deepEqual((await agreed('claim.resolve', { saleIds: sales.map(sale => sale.id) })).shown, { title: 'Decide which partner earns credit for a sale',
    text: list(sale => `${sale.id}: ${usd(sale.cents)} from ${sale.customer} on ${day(sale.occurredAt)}, credit to ${partner(sale)}`),
    lines: ['Resolve referral credit under existing terms. No commission is posted yet.', `100 sales, ${all} in all`, note] })

  const commission = rows => usd(total(rows) / 10)
  const post = (await agreed('commission.reconcile', {})).shown
  assert.deepEqual([post.title, post.more, post.lines], ['Post earned commission to what partners are owed', undefined, [
    'Post earned commissions and adjustments. No funds move.', `${commission(sales)} for 100 sales`,
    `North Agency: ${commission(by('Alder & Voss'))} for 50 sales`, `South Studio: ${commission(by('Birch Labs'))} for 50 sales`, note]])
  assert.deepEqual(post.text.split('\n').sort(), sales.map(sale =>
    `${partner(sale)}: ${commission([sale])} on sale ${sale.id} from ${sale.customer}, ${usd(sale.cents)}, ${day(sale.occurredAt)}, payable from ${day(ripe(sale))}`).sort())

  // The payout: 20 sales of one partner. The five still in their waiting time are left out by name.
  const cutoff = '2026-03-24T00:00:00.000Z', due = by('Alder & Voss').filter(sale => ripe(sale) <= cutoff), waiting = by('Alder & Voss').filter(sale => sale.occurredAt <= cutoff && ripe(sale) > cutoff)
  const { shown: prepare, result: batch } = await agreed('payout.prepare', { id: 'march', mode: 'live', partnerId: 'north', cutoff })
  const sum = commission(due), row = sale => `Sale ${sale.id} from ${sale.customer}, ${usd(sale.cents)}, ${day(sale.occurredAt)}: ${commission([sale])}`
  assert.equal(batch.cents, total(due) / 10)
  assert.deepEqual([prepare.title, prepare.subject, prepare.lines], ['Prepare a partner’s payout statement', `North Agency, live payout of ${sum}`, [
    'Stage a batch without submitting a payment.', `${sum} for 20 commissions`, 'Earned and payable up to Mar 24, 2026', `Not in this payout: ${commission(waiting)} in 5 commissions`, note]])
  assert.deepEqual(prepare.text.split('\n').sort(), [...due.map(row), ...waiting.map(sale => row(sale) + ', not in this payout: still in its waiting time')].sort())

  const { shown: { lines: [...look], ...inspect } } = await agreed('payout.export', { id: 'march' })
  evidence(look.splice(2, 1)[0])
  assert.deepEqual([inspect, look], [{ title: 'Inspect a prepared payout statement', subject: `North Agency, live payout of ${sum}` }, [
    'Private inspection only. No delivery, payment approval, transfer or change to paid status.', 'Covers 20 sales, earned and payable up to Mar 24, 2026', 'Amount: ' + sum.replace(' ', '\u00a0')]])

  const receipt = async (id, cents, before) => {
    const { shown: { lines: [...lines], text, ...rest }, result } = await agreed('payout.record_receipts', { id, batchId: 'march', status: 'settled', cents, evidence: 'transfer/' + id, occurredAt: '2026-03-30T00:00:00Z' })
    evidence(lines.pop())
    assert.equal(lines.pop(), noteOfPayout)
    assert.deepEqual([rest, lines], [{ title: 'Record what became of a payment to a partner', subject: `North Agency, live payout of ${sum}` }, [
      'Record external payment evidence. No funds move.', `Paid: ${usd(cents)} on Mar 30, 2026`, `The whole payout is ${sum}. Before this, ${before} is recorded as paid on it`,
      'Earned and payable up to Mar 24, 2026', 'Record ' + id]])
    assert.deepEqual(text.split('\n').sort(), due.map(row).sort())
    return result
  }
  assert.equal((await receipt('one', 2000, 'nothing')).settledCents, 2000)
  assert.equal((await receipt('two', batch.cents - 2000, 'USD 20.00')).settledCents, batch.cents)
  // A held read names itself too. The owner's answer belongs to exactly these fields.
  assert.deepEqual((await agreed('report.run', undefined, { data: { mode: 'live' } })).shown, { title: 'Read the partner report', lines: ['Data: {"mode":"live"}'] })
})

test('a No reaches the agent with its reason and a Yes acts once, also pressed twice and asked again', async t => {
  const lab = await asking(t), { s, ask } = lab
  await recorded(lab)
  const book = () => savedBook(s.env.DB), before = await book()
  const declined = await ask('claim.resolve', { saleId: 'pay-1' })
  assert.equal((await declined.no('They were our customer before.')).approval.state, 'rejected')
  assert.deepEqual([failure(await declined.again()).code, failure(await declined.again()).reason, (await declined.today()).state],
    ['approval_rejected', 'They were our customer before.', 'rejected'])
  assert.deepEqual(await book(), before)

  // The same call asked twice is one request. A second one waits beside it.
  const first = await ask('source.reconcile', { facts: [{ ...sales[0], id: 'pay-101', saleId: 'pay-101', cents: 700 }] })
  assert.equal((await ask('source.reconcile', undefined, first.input)).id, first.id)
  const second = await ask('claim.resolve', { saleId: 'pay-2' })
  const pressed = await Promise.all([first.yes(), first.yes()])
  assert.ok(pressed.some(reply => reply.approval?.state === 'executed'), JSON.stringify(pressed))
  const [one, two] = [await first.again(), await first.again()]
  assert.deepEqual(one.structuredContent, two.structuredContent)
  assert.equal((await book()).facts.filter(fact => fact.id === 'pay-101').length, 1)

  // The records moved on, and a yes to the other request still does what it says, so it waits and runs.
  assert.equal((await second.today()).state, 'pending')
  assert.equal((await second.yes()).approval.state, 'executed')
  assert.equal((await book()).decisions.at(-1).saleId, 'pay-2')
  const old = await s.tool('claim.resolve', { ...second.input, idempotency_key: 'asked-too-late' })
  assert.equal(failure(old).code, 'revision_conflict', 'A call that can no longer run never reaches the owner')

  // What a partner enters meanwhile changes nothing the owner read, so the yes still counts.
  const agency = await member(s, 'agency')
  await lab.agreed('partner.set_membership', undefined, { revision: (await second.again()).structuredContent.revision, idempotency_key: 'contact',
    data: { id: 'east', name: 'East Agency', termsId: terms.id, acceptedAt: '2026-01-05T00:00:00Z', evidence: 'agreement/east', contacts: [{ email: 'agency@example.test', role: 'sales' }] } })
  await lab.agreed('claim.record', { id: 'intro-east', partnerId: 'east', actor: 'agency@example.test', customer: 'Alder & Voss', offering: 'Annual',
    kind: 'introduction', occurredAt: '2026-01-25T00:00:00Z', evidence: 'crm/east' })
  await lab.agreed('claim.resolve', { saleId: 'pay-1' })
  const dispute = async evidence => {
    const page = await (await s.request(new Request(origin + '/app?partner=east', { headers: { cookie: agency.cookie } }))).text()
    const entered = await s.request(post('/app/dispute', agency.cookie, { partnerId: 'east', saleId: 'pay-1', claimId: 'intro-east',
      evidence, revision: page.match(/name="revision" value="([^"]+)"/)[1] }))
    assert.equal(entered.status, 200)
  }
  const { revision } = lab, posting = { data: {}, revision, idempotency_key: 'posting' }
  // Only a first objection to a sale in this posting does, because the owner reads it beside the sum.
  const unaware = await ask('commission.reconcile', undefined, posting)
  await dispute('crm/east')
  assert.equal((await unaware.today()).state, 'ended')
  assert.match((await unaware.again()).content[0].text, /Now: .*East Agency.*Disputed on/)
  const waiting = await ask('commission.reconcile', undefined, { ...posting, revision: revision + 1, idempotency_key: 'posting-again' })
  await dispute('crm/east-more')
  assert.equal((await waiting.today()).state, 'pending')
  assert.equal((await waiting.yes()).approval.state, 'executed')
  const { lines, extra } = await book()
  assert.deepEqual([lines.length, extra['decision.disputes'].length], [sales.length + 1, 2], 'Every payment of both customers, with pay-101')

  // A decided request keeps no customer, partner or address.
  assert.doesNotMatch(JSON.stringify([await first.view(), await declined.view()]), /Alder|Birch|North|South|East/)
})

test('Pause, unpairing, a limit and a stricter rule win over a waiting request, and nobody else reads it', async t => {
  const lab = await asking(t), { s, ask } = lab
  await recorded(lab)
  const paused = await ask('claim.resolve', { saleId: 'pay-1' }), { request } = paused
  for (const wrong of [{ id: crypto.randomUUID() }, { decision: crypto.randomUUID() }, { actor: 'another-agent' }, { owner: 'somebody-else' }])
    assert.deepEqual(await s.today({ ...request, ...wrong }), { status: 404 }, JSON.stringify(wrong))
  for (const claims of [{ business: 'another-business' }, { sub: 'another-tool' }, { aud: 'https://other.test' }, { exp: 1 }])
    assert.notEqual((await s.today(request, claims)).state, 'pending', JSON.stringify(claims))

  await s.adopt(askOwner(), { paused: true })
  assert.deepEqual(await paused.today(), { status: 404 })
  assert.equal(failure(await s.tool('commission.reconcile', { ...paused.input, data: {}, idempotency_key: 'paused' })).code, 'agents_paused')
  await s.adopt(askOwner())
  assert.equal((await paused.today()).state, 'refused', 'Pause ends a request for good')
  const waiting = await ask('claim.resolve', { saleId: 'pay-1' })

  // A limit counts the whole company exposure, as before, and refuses before anybody is asked.
  const within = max => askOwner({ id: 'above', class: 'money', agent: 'workflow-agent', do: 'blocked' },
    { id: 'within', class: 'money', agent: 'workflow-agent', seed: 'rattan', do: 'approval', approver: ['sponsor'], wait: 'PT1H', max: { amount: max, currency: 'USD' } })
  const exposure = total(sales), count = () => s.env.DB.prepare('SELECT COUNT(*) AS n FROM agent_door_approvals').first('n')
  await s.adopt(within(exposure - 1))
  const asked = await count()
  assert.equal(failure(await s.tool('commission.reconcile', { ...waiting.input, data: {}, idempotency_key: 'limit' })).code, 'policy_blocked')
  assert.equal(await count(), asked)
  assert.equal((await waiting.today()).state, 'ended', 'The stricter rule ends the request that waited')
  await s.adopt(within(exposure))
  await ask('commission.reconcile', {})

  // Somebody besides the owner has to answer: the request stays on the tool's page and names no Business.
  const rule = { id: 'all', class: '*', do: 'approval', approver: ['role:owner', 'role:editor'], wait: 'PT1H' }
  await s.adopt({ ...autonomousPolicy(), rules: [rule] })
  const both = await s.tool('commission.reconcile', { ...waiting.input, data: {}, idempotency_key: 'both' })
  assert.equal(both.resultType, 'input_required')
  assert.equal(both._meta['com.runeditrun/business-request'], undefined)

  const last = await (await s.adopt(askOwner()), ask('commission.reconcile', {}))
  await s.roster(null, true)
  assert.deepEqual(await last.today(), { status: 404 })
  assert.deepEqual((await savedBook(s.env.DB)).lines, [], 'Nothing was posted')
})
