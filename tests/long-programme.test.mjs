// A programme that has outgrown one stored value keeps recording payments, refunds and payouts.
// Quillnest's moved programme is saved as an earlier version saved it, just under Cloudflare D1's
// documented 2,000,000 bytes for a row, on a local D1 held to that limit.
// RATTAN_BUILT_WORKER=1 runs the emitted Worker.
import assert from 'node:assert/strict'
import test from 'node:test'
import { wholeSql } from '../scripts/whole-programme.mjs'
import { current, execute } from '../src/rattan/store.ts'
import { installation } from './installation.mjs'
import { moveIn, offering } from './moving-company/move.mjs'
import { holdToLimit, limit, rewrite, savedBook } from './saved.mjs'

const saved = async db => (await db.prepare('SELECT * FROM rattan_revisions ORDER BY revision').all()).results
const total = (rows, key = 'cents') => rows.reduce((sum, row) => sum + row[key], 0)
const pay = (id, customer, occurredAt, cents, extra) => ({ id, saleId: id, kind: 'sale', customer, offering, occurredAt, mode: 'live', cents, evidence: 'stripe/' + id, ...extra })

test('A programme at the size of one stored value goes on taking payments, refunds and payouts', async t => {
  const { call, attempt, day, world, store, stopped } = await moveIn(t)
  const db = store.env.DB
  const size = async () => Buffer.byteLength(JSON.stringify(await savedBook(db)))
  const direct = (name, count) => call('source.reconcile', { facts: Array.from({ length: count }, (_, i) => pay(`${name}-${i}`, `${name}-${i}`, '2031-11-01T08:00:00Z', 4900)) })
  const start = await size()
  await direct('one', 900)
  const each = (await size() - start) / 900
  await direct('two', Math.floor((limit - 700 - await size()) / each))
  await rewrite(db, () => {})
  await holdToLimit(db)
  const [upgraded] = (await saved(db)).slice(-1), before = JSON.parse(upgraded.body)
  assert.ok(Buffer.byteLength(upgraded.body) > limit - 2000)

  // The first week after the upgrade: a renewal, its refund and a payout, through the signed door.
  const account = world.accounts.find(row => row.partner.campaign === 'standard' && !stopped.has(row.partner.id) && row.payments.length > 1 && row.payments[0].at > '2031-06-01' && row.payments[0].cents === 19900)
  await day('2031-11-03T17:00:00Z')
  const renewal = { facts: [pay('ch_after', account.id, '2031-11-03T09:00:00Z', 19900)] }
  await call('source.reconcile', renewal)
  await call('claim.resolve', { saleId: 'ch_after' })
  await call('commission.reconcile')
  await day('2031-11-04T17:00:00Z')
  await call('source.reconcile', { facts: [pay('re_after', account.id, '2031-11-04T09:00:00Z', 9950, { saleId: 'ch_after', kind: 'refund' })] })
  await call('commission.reconcile')
  assert.equal(total((await call('commission.explain', { saleId: 'ch_after' })).lines), 1990)
  // The same payment sent again adds nothing.
  const { revision } = await attempt('source.reconcile', renewal)
  const steps = (await saved(db)).filter(row => row.revision > upgraded.revision)
  assert.equal(steps.at(-1).revision, revision)
  assert.ok(steps.every(row => row.body.length < 4000), 'each change keeps only itself')
  const book = await savedBook(db)
  assert.ok(Buffer.byteLength(JSON.stringify(book)) > limit)
  assert.deepEqual([total(book.facts) - total(before.facts), total(book.lines) - total(before.lines)], [29850, 1990])

  // Two agents record at once. One wins, the other is told, and nothing is counted twice.
  await day('2031-12-04T17:00:00Z')
  const partnerId = account.partner.id, cutoff = '2031-12-04T00:00:00Z'
  const at = (await current(db)).revision
  const both = await Promise.all(['a', 'b'].map(id => store.tool('source.reconcile', { data: { facts: [pay('ch_' + id, account.id, '2031-12-03T09:00:00Z', 19900)] }, revision: at, idempotency_key: 'both-' + id })))
  assert.deepEqual(both.map(row => row._meta?.['com.runeditrun/error']?.code).filter(Boolean), ['revision_conflict'])
  assert.equal((await savedBook(db)).facts.filter(fact => ['ch_a', 'ch_b'].includes(fact.id)).length, 1)
  await call('workspace.revision')
  await call('commission.reconcile')
  const open = (await savedBook(db)).batches.filter(row => row.partnerId === partnerId && row.cents).at(-1)
  const last = (await savedBook(db)).receipts.findLast(row => row.batchId === open.id)
  if (last?.status !== 'settled') await call('payout.record_receipts', { id: 'last-run', batchId: open.id, status: 'settled', cents: open.cents, evidence: last?.evidence ?? 'rewardful/october-run', occurredAt: '2031-12-04T01:00:00Z' })
  const close = await call('payout.prepare', { id: 'november', partnerId, mode: 'live', cutoff })
  assert.ok(close.availableToSubmitCents > 0)
  await day('2031-12-05T17:00:00Z')
  await call('payout.record_receipts', { id: 'bank', batchId: 'november', status: 'settled', cents: close.availableToSubmitCents, evidence: 'bank/1', occurredAt: '2031-12-05T16:00:00Z' })
  const statement = (await store.tool('payout.export', { data: { id: 'november' }, revision: (await current(db)).revision, idempotency_key: 'statement' })).structuredContent.result
  assert.deepEqual([statement.settledCents, statement.outstandingCents], [close.availableToSubmitCents, 0])

  // A restored copy is the same programme. A copy with a revision missing is refused, never misread.
  const rows = await saved(db), copy = (await installation(t)).env.DB
  const insert = row => copy.prepare('INSERT INTO rattan_revisions VALUES(?,?,?,?,?)').bind(...Object.values(row))
  await copy.batch(rows.map(insert))
  assert.deepEqual(await current(copy), await current(db))
  await copy.prepare('DELETE FROM rattan_revisions WHERE revision=?').bind(rows.at(-3).revision).run()
  await assert.rejects(current(copy), /revision is missing/)
})

test('A change larger than one row lands whole or not at all', async t => {
  const { env: { DB: db } } = await installation(t)
  await holdToLimit(db)
  const ctx = { actor: 'owner@example.test', role: 'owner', origin: 'https://rattan.test', now: '2031-11-01T09:00:00.000Z' }
  const add = { add: book => { for (let i = 0; i < 9000; i++) book.facts.push(pay('ch_' + i, 'Señor ' + i, ctx.now, i, { note: 'é'.repeat(100) })) } }
  await db.prepare(`CREATE TRIGGER lost_connection BEFORE INSERT ON rattan_revisions WHEN NEW.revision=3 BEGIN SELECT RAISE(ABORT, 'lost'); END`).run()
  await assert.rejects(execute(db, add, 'add', {}, ctx, true, 0), /lost/)
  assert.deepEqual(await saved(db), [])
  await db.prepare('DROP TRIGGER lost_connection').run()
  const { revision } = await execute(db, add, 'add', {}, ctx, true, 0)
  assert.equal((await saved(db)).length, revision)
  assert.ok(revision > 2)
  assert.equal(total((await savedBook(db)).facts), 9000 * 8999 / 2)
  // A second writer that started from the same empty programme changes nothing.
  await assert.rejects(execute(db, add, 'add', {}, ctx, true, { revision: 0, base: 0, saved: null, book: { ...await savedBook(db, 0) } }), /newer revision/)
  assert.equal((await saved(db)).length, revision)
})

test('A backup that ends inside a change, or is restored during a call, never yields a wrong programme', async t => {
  const { env: { DB: db } } = await installation(t)
  const ctx = { actor: 'owner@example.test', role: 'owner', origin: 'https://rattan.test', now: '2031-11-01T09:00:00.000Z' }
  const commands = { add: (book, { id, count }) => { for (let i = 0; i < count; i++) book.facts.push(pay(id + i, 'direct', ctx.now, 100, { note: 'x'.repeat(200) })) } }
  const add = (id, count = 1, from) => execute(db, commands, 'add', { id, count }, ctx, true, from)
  await add('one')
  await add('two')
  const held = await current(db)
  // The store goes back to its first payment while a call still holds the second.
  await db.prepare('DELETE FROM rattan_revisions WHERE revision=2').run()
  await assert.rejects(add('late', 1, structuredClone(held)), /newer revision/)
  await add('other')
  await assert.rejects(add('late', 1, structuredClone(held)), /newer revision/)
  assert.deepEqual((await savedBook(db)).facts.map(row => row.id), ['one0', 'other0'])
  const { committedRevision } = await add('many', 9000)
  assert.ok(committedRevision > 3)
  await db.prepare('DELETE FROM rattan_revisions WHERE revision=?').bind(committedRevision).run()
  await assert.rejects(current(db), /revision is missing/)
})

test('An earlier version can take the programme back with every payment in it', async t => {
  const { call, day, store } = await moveIn(t)
  const db = store.env.DB
  await day('2031-11-03T17:00:00Z')
  await call('source.reconcile', { facts: [pay('ch_kept', 'direct', '2031-11-03T09:00:00Z', 4900)] })
  const book = await savedBook(db), rows = await saved(db)
  const apply = sql => db.batch(sql.split(/;\n/).filter(Boolean).map(statement => db.prepare(statement)))
  const stale = wholeSql(rows)
  await call('source.reconcile', { facts: [pay('ch_meanwhile', "O'Brien", '2031-11-03T10:00:00Z', 4900)] })
  // A payment arrived after the rows were read, so the prepared file must not hide it.
  await apply(stale)
  assert.equal((await saved(db)).length, rows.length + 1)
  await apply(wholeSql(await saved(db)))
  const newest = await db.prepare('SELECT body FROM rattan_revisions ORDER BY revision DESC LIMIT 1').first('body')
  assert.deepEqual(JSON.parse(newest).facts.map(row => row.id), [...book.facts.map(row => row.id), 'ch_meanwhile'])
  // This version goes on from there too.
  await call('workspace.revision')
  await call('source.reconcile', { facts: [pay('ch_forward', 'direct', '2031-11-03T11:00:00Z', 4900)] })
  assert.equal((await savedBook(db)).facts.length, book.facts.length + 2)
})
