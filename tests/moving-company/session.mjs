// One signed agent on one local store, following the company's calendar. Pass a trace file to keep every call.
import assert from 'node:assert/strict'
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { autonomousPolicy } from '../agent-signing.mjs'
import { datedStore, setClock } from '../clock.mjs'
import { origin, post } from '../close.mjs'
import { installation } from '../installation.mjs'

const reads = /^(workspace|report|programme\.(read|preview)|portal\.read|partner\.read|source\.inspect|claim\.(explain|disputes)|commission\.(explain|preview))/
export async function session(t, start, trace = process.env.RATTAN_MOVE_TRACE) {
  setClock(t, start)
  const dir = mkdtempSync(join(tmpdir(), 'rattan-move-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const s = await installation(t, join(dir, 'store'), process.env.RATTAN_BUILT_WORKER === '1' ? datedStore : undefined)
  await s.adopt(autonomousPolicy())
  let revision = 0, key = 0
  async function attempt(name, data = {}) {
    const answer = await s.tool(name, reads.test(name) ? { data } : { data, revision, idempotency_key: 'move-' + ++key })
    if (trace) appendFileSync(trace, JSON.stringify({ at: new Date().toISOString(), call: 'rattan.' + name, data, answer: answer.structuredContent ?? answer }) + '\n')
    if (answer.status || answer.isError) return { refused: answer._meta?.['com.runeditrun/error'] ?? answer }
    if (typeof answer.structuredContent.revision === 'number') revision = answer.structuredContent.revision
    return answer.structuredContent
  }
  async function call(name, data) {
    const answer = await attempt(name, data)
    assert.equal(answer.refused, undefined, name + ' ' + JSON.stringify(answer.refused)?.slice(0, 3000))
    return answer.result
  }
  async function day(instant) {
    setClock(t, instant)
    await s.roster(null)
    await s.adopt(autonomousPolicy())
    await call('workspace.revision')
  }
  // OWNER, then PARTNER. The owner gives sign-in access and the named person accepts in their own session.
  async function accept(inviteId, termsId) {
    const form = post('/app/partners/access', s.cookie, { inviteId })
    form.headers.set('cf-connecting-ip', '192.0.2.1')
    const token = (await (await s.request(form)).text()).match(/\/auth\/confirm\?token=([\w-]+)/)[1]
    const joined = await s.account('confirm', { token }), cookie = joined.headers.get('set-cookie').split(';')[0]
    const { pathname, search } = new URL(joined.headers.get('location'), origin)
    const page = await s.request(new Request(new URL(pathname + search, origin), { headers: { cookie } }))
    const offer = (await page.text()).match(/name="revision" value="([^"]+)"/)[1]
    assert.equal((await s.request(post(pathname + search, cookie, { termsId, revision: offer }))).status, 303)
    await call('workspace.revision')
  }
  return { attempt, call, day, accept, store: s }
}
