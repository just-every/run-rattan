import assert from 'node:assert/strict'
import test from 'node:test'
import { emptyBook } from '../src/rattan/model.ts'
import { kit } from '../src/rattan/portal/materials.ts'

const first = '2026-01-01T00:00:00Z'
const change = '2026-02-01T00:00:00.050Z'
const end = '2026-03-01T00:00:00+00:00'

function materials(rows, termsId, when) {
  const book = emptyBook()
  book.extra.portal = rows
  return kit(book, '', termsId, true, Date.parse(when)).materials
}

test('reopening dated kits keeps a replacement and its withdrawal separate from the other kit', () => {
  const brochure = { kind: 'asset', id: 'loom / brochure', termsId: 'loom', version: 'print-9',
    title: 'Workshop brochure', source: 'Print register 9', url: 'https://workshop.invalid/shared.pdf',
    publishedAt: first, publishedBy: 'fixture' }
  const other = { ...brochure, id: 'wheel / brochure', termsId: 'wheel' }
  const replacement = { ...brochure, version: 'print-10', source: 'Print register 10',
    url: 'https://workshop.invalid/loom.pdf', publishedAt: change }
  const reprint = { ...replacement, version: 'print-11', publishedAt: end }
  const withdrawn = { ...reprint, version: 'stop', expiresAt: end }
  const saved = JSON.stringify([replacement, other, brochure, reprint, withdrawn, reprint])
  const rows = JSON.parse(saved)

  const [stopped] = materials(rows, 'loom', end)
  assert.equal(stopped.version, 'stop')
  assert.equal(stopped.expiresAt, end)
  assert.deepEqual(stopped.issues, ['expired'])
  assert.equal(stopped.url, null)
  const [updated] = materials(rows, 'loom', change)
  assert.deepEqual([updated.version, updated.publishedAt, updated.source, updated.url],
    ['print-10', change, 'Print register 10', replacement.url])
  assert.equal(materials(rows, 'loom', '2026-02-01T00:00:00Z')[0].version, 'print-9')
  const wheel = materials(rows, 'wheel', end)
  assert.deepEqual(wheel.map(item => [item.id, item.version, item.publishedAt, item.url]),
    [['wheel / brochure', 'print-9', first, other.url]])
  assert.equal(JSON.stringify(rows), saved)

  const conflict = [...rows, { ...replacement, url: 'https://workshop.invalid/wrong.pdf' }]
  assert.throws(() => materials(conflict, 'loom', end), /Material version reused/)
  assert.deepEqual(materials(conflict, 'wheel', end), wheel)
})

test('the kit identifies unusable copy by kind, source and version without offering the text for reuse', () => {
  const fields = { publishedAt: first, publishedBy: 'fixture', version: 'v1', title: 'Finish',
    id: 'finish', text: 'Matte finish' }
  const rows = [
    { ...fields, kind: 'product_fact', source: 'Sample card', supported: false },
    { ...fields, kind: 'disclosure', source: 'Copy sheet', expiresAt: end },
  ]
  assert.equal(materials(rows, 'loom', first)[1].text, fields.text)
  assert.deepEqual(materials(rows, 'loom', end).map(item =>
    [item.kind, item.source, item.version, item.issues, item.text]), [
    ['product_fact', 'Sample card', 'v1', ['unsupported'], null],
    ['disclosure', 'Copy sheet', 'v1', ['expired'], null],
  ])
})
