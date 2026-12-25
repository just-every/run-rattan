// Open offers: the owner lets several people sign in with one press, and the company can take an offer back.
// RATTAN_BUILT_WORKER=1 runs the emitted Worker.
import assert from 'node:assert/strict'
import test from 'node:test'
import { asking, failure, terms } from './owner-request.mjs'

const origin = 'https://rattan.test'
const people = ['Alma', 'Birk', 'Cleo', 'Dara']
const offer = name => ({ id: 'offer-' + name.toLowerCase(), partnerId: name.toLowerCase(), name: name + ' Media', email: name.toLowerCase() + '@example.test', role: 'finance',
  termsId: terms.id, expiresAt: new Date(Date.now() + 7 * 864e5).toISOString() })

test('one press gives several people their sign-in link, and a withdrawn offer can no longer be accepted', async t => {
  const lab = await asking(t), { s, agreed } = lab
  const page = async (path, cookie = s.cookie) => (await s.request(new Request(new URL(path, origin), { headers: { cookie } }))).text()
  const post = (path, fields, headers) => {
    const body = new URLSearchParams(fields).toString()
    return s.request(new Request(origin + path, { method: 'POST', body, headers: { origin, 'content-type': 'application/x-www-form-urlencoded', 'content-length': String(body.length), ...headers } }))
  }
  const give = ids => post('/app/partners/access', ids.map(id => ['inviteId', id]), { cookie: s.cookie, 'cf-connecting-ip': '192.0.2.1' })
  await agreed('programme.publish', terms)
  await agreed('partner.invite', offer('Alma'))
  assert.doesNotMatch(await page('/app/partners'), /type="checkbox"/)
  for (const name of people.slice(1)) await agreed('partner.invite', offer(name))
  const ticked = [...(await page('/app/partners')).matchAll(/name="inviteId" value="([^"]+)" checked/g)].map(row => row[1])
  assert.deepEqual(ticked, people.map(name => offer(name).id))

  // The company takes one offer back while the page is still open.
  const { shown, result } = await agreed('partner.invite', { id: 'offer-dara', withdraw: true, evidence: 'note/changed-plan' })
  assert.equal(shown.subject, 'Dara Media, offer withdrawn')
  assert.ok(shown.lines.includes('Offered to dara@example.test'))
  assert.equal(result.status, 'withdrawn')
  assert.match(await page('/app/partners'), /Dara Media · Withdrawn/)

  const given = await (await give(ticked)).text()
  assert.match(given, /Sign-in access for 3 of 4 offers/)
  assert.match(given, /<h2>offer-dara<\/h2><p class="notice">No access given\. This offer is no longer open/)
  const links = [...given.matchAll(/\/auth\/confirm\?token=([\w-]+)/g)].map(row => row[1])
  assert.equal(new Set(links).size, 3)
  // The same press again, as after a lost page, makes no second link. A page opened since then can.
  assert.match(await (await give(ticked)).text(), /Sign-in access for 0 of 4 offers/)
  const partners = await page('/app/partners')
  assert.doesNotMatch(partners, /type="checkbox"/)
  const known = partners.match(/name="inviteId" value="offer-cleo"><input type="hidden" name="link" value="([^"]+)"/)[1]
  const renew = () => post('/app/partners/access', { inviteId: 'offer-cleo', link: known }, { cookie: s.cookie, 'cf-connecting-ip': '192.0.2.1' })
  assert.deepEqual([(await renew()).status, (await renew()).status], [200, 409])
  assert.equal((await give([])).status, 400)

  // Each link signs in its own person, who reads the offer. Withdrawn afterwards, it cannot be accepted.
  const joined = await s.account('confirm', { token: links[0] })
  const cookie = joined.headers.get('set-cookie').split(';')[0], address = '/partner/invitations?inviteId=offer-alma'
  const open = await page(address, cookie), revision = open.match(/name="revision" value="([^"]+)"/)[1]
  await agreed('partner.invite', { id: 'offer-alma', withdraw: true, evidence: 'note/changed-plan' })
  const accept = await post(address, { termsId: terms.id, revision }, { cookie })
  assert.equal(accept.status, 409)
  const closed = await page(address, cookie)
  assert.match(closed, /Partner invitation · withdrawn.*This offer cannot be accepted/s)
  assert.doesNotMatch(closed, /Accept this version/)

  const again = await s.tool('partner.invite', { data: offer('Alma'), revision: lab.revision, idempotency_key: crypto.randomUUID() })
  assert.match(JSON.stringify(failure(again)) + again.content?.[0].text, /was withdrawn\. Prepare a new one under a new id/)
  await agreed('partner.invite', { ...offer('Alma'), id: 'offer-alma-2' })
})
