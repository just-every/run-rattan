// Requests across an update and back, and a tool that is paired with no Business.
// RATTAN_BUILT_WORKER=1 with RATTAN_BASE_WORKER=/path/to/v0.1.32/dist/server runs the released Worker in between.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { database, installation } from './installation.mjs'
import { asking, failure, recorded } from './owner-request.mjs'
import { savedBook } from './saved.mjs'

const released = process.env.RATTAN_BUILT_WORKER === '1' && process.env.RATTAN_BASE_WORKER

test('requests waiting at the update can still be answered here, and the way back keeps every record', { skip: !released }, async t => {
  const lab = await asking(t), { s, ask } = lab
  await recorded(lab)
  const owner = async (path, body) => (await s.send('/agents/api/approvals/' + path, body, { cookie: s.cookie })).json()
  const answer = async (id, action, reason) => {
    const { approval: { revision, summary_sha256 } } = await owner(id)
    return (await owner(`${id}/${action}`, { revision, summary_sha256, ...(reason ? { reason } : {}) })).approval
  }
  const id = held => held._meta['com.runeditrun/approval'].id
  const book = () => savedBook(s.env.DB)
  const token = await s.authorize()
  const call = (name, input) => token('tools/call', { name: 'rattan.' + name, arguments: input })
  const input = data => ({ data, revision: lab.revision, idempotency_key: crypto.randomUUID() })
  const before = await book()

  // The released version holds three calls. Nothing in its answer reaches the owner's Today.
  await s.reopen(released)
  const [money, declined, read] = [['claim.resolve', input({ saleId: 'pay-1' })], ['commission.reconcile', input({})], ['report.run', { data: { mode: 'live' } }]]
  const waiting = []
  let resume
  for (const held of [money, declined, read]) {
    const reply = await call(...held)
    assert.equal(reply.resultType, 'input_required')
    assert.equal(reply._meta['com.runeditrun/business-request'], undefined)
    waiting.push(id(reply))
    resume = reply.requestState
  }

  // After the update the same bearer and the same calls find the same requests.
  await s.reopen()
  for (const [index, held] of [money, declined].entries()) {
    const reply = await call(...held)
    assert.deepEqual([reply.resultType, id(reply), reply._meta['com.runeditrun/business-request']], ['input_required', waiting[index], undefined])
  }
  const late = await answer(waiting[0], 'approve')
  assert.deepEqual([late.state, late.code], ['refused', 'approval_evidence_changed'], 'The request now says more than the owner saw')
  assert.equal((await answer(waiting[1], 'reject', 'Wait for March.')).state, 'rejected')
  assert.equal(failure(await call(...declined)).reason, 'Wait for March.')
  assert.equal((await answer(waiting[2], 'approve')).state, 'executed', 'A waiting read says what it said before and runs')
  const page = await token('tools/call', { name: 'rattan.report.run', arguments: read[1], requestState: resume })
  assert.ok(page.structuredContent, JSON.stringify(failure(page)))
  assert.deepEqual(await book(), before)
  const again = await ask('claim.resolve', undefined, { ...money[1], idempotency_key: 'asked-again' })
  assert.equal((await again.yes()).approval.state, 'executed', 'Asked again, the refused call reaches the owner and runs')
  const { structuredContent: decision } = await again.again()

  // One of each new record: a decided request, three that wait and the owner's lasting yes, which Rattan itself never asks for.
  const at = { revision: decision.revision }
  const left = await ask('commission.reconcile', undefined, { data: {}, ...at, idempotency_key: 'left' })
  const closed = await ask('claim.resolve', undefined, { data: { saleId: 'pay-2' }, ...at, idempotency_key: 'closed' })
  const agreed = await ask('claim.resolve', undefined, { data: { saleId: 'pay-4' }, ...at, idempotency_key: 'agreed' })
  await s.env.DB.prepare(`INSERT INTO agent_door_standing_approvals(id,business,installation,owner,native_owner,surface,rule,classes,granted_at,granted_by_approval)
    VALUES('lasting','example-business','rattan-test','business-owner','owner','rattan.example','all','[]','2026-12-23T00:00:00Z','earlier')`).run()
  const lasting = async () => (await s.env.DB.prepare('SELECT * FROM agent_door_standing_approvals').all()).results
  const kept = { book: await book(), lasting: await lasting() }

  // Back on the released version: outcomes replay, waiting requests are found, and a No there closes one.
  await s.reopen(released)
  assert.deepEqual((await again.again()).structuredContent, decision)
  for (const request of [left, closed, agreed]) {
    const reply = await request.again()
    assert.deepEqual([reply.resultType, id(reply)], ['input_required', request.id])
  }
  assert.deepEqual(await left.today(), { status: 404 }, 'The released version answers no Business')
  assert.equal((await answer(closed.id, 'reject', 'Not this one.')).state, 'rejected')
  assert.equal((await answer(agreed.id, 'approve')).code, 'approval_evidence_changed', 'A yes there runs nothing and ends the request')
  assert.deepEqual({ book: await book(), lasting: await lasting() }, kept)

  // Forward again: the No stands, the other request is back on Today and runs once.
  await s.reopen()
  assert.equal((await closed.today()).state, 'rejected')
  assert.equal((await left.today()).state, 'pending')
  assert.equal((await left.yes()).approval.state, 'executed')
  assert.deepEqual((await left.again()).structuredContent, (await left.again()).structuredContent)
  assert.equal((await book()).lines.length, 50, 'Each sale of the credited customer is posted once')
  assert.deepEqual(await lasting(), kept.lasting)
})

test('without a Business the owner’s pages work and no agent or signed read gets in', async t => {
  const createStore = process.env.RATTAN_BUILT_WORKER === '1' ? (await import('./worker.mjs')).workerStore : database
  const dir = mkdtempSync(join(tmpdir(), 'rattan-alone-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const s = await installation(t, join(dir, 'store'), (t, filename, bindings) => {
    for (const name of Object.keys(bindings)) if (name.startsWith('RER_')) delete bindings[name]
    return createStore(t, filename, bindings)
  })
  const status = async (path, body, headers) => (await s.send(path, body, headers)).status
  assert.equal(await status('/agents', undefined, { cookie: s.cookie }), 200)
  assert.deepEqual((await (await s.send('/agents/api/approvals', undefined, { cookie: s.cookie })).json()).approvals, [])
  assert.equal(await status('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }), 401)
  for (const path of ['/api/rer/agent-policy', '/api/rer/native-approval-read', '/api/rer/standing-approvals-read', '/api/rer/agent-grants'])
    assert.equal(await status(path, { pull: 'none' }), 404, path)
})
