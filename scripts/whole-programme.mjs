// The way back to a version that reads each revision as the whole programme (v0.1.28 and earlier).
// Close writes first. Then:
//   wrangler d1 execute DB --remote --json --command "SELECT revision, body FROM rattan_revisions WHERE revision >= (SELECT COALESCE(MAX(revision), 0) FROM rattan_revisions WHERE json_type(body) = 'object') ORDER BY revision" > rows.json
//   node scripts/whole-programme.mjs rows.json > whole.sql
//   wrangler d1 execute DB --remote --file whole.sql
// The first command reads the last whole revision and every change after it, because an older store
// holds a whole copy for every revision. The result adds one revision holding everything recorded so
// far and changes no earlier one. If a payment arrived in between, it adds nothing: read the rows
// again. Every version can read the result.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { replay } from '../src/rattan/store.ts'

const quote = text => `'${text.replaceAll("'", "''")}'`

export function wholeSql(rows, now = new Date().toISOString()) {
  // Older whole revisions each stand alone. Start at the last one.
  const start = rows.findLastIndex(row => row.body.startsWith('{'))
  const { revision, book } = replay(rows.slice(Math.max(start, 0)))
  if (!revision) throw Error('There is no programme to save')
  const body = JSON.stringify(book), bytes = Buffer.byteLength(body)
  if (bytes > 1_999_000) throw Error(`The programme is ${bytes} bytes. An earlier version cannot hold more than 2,000,000, so stay on this one`)
  // One statement takes at most 100,000 bytes.
  const letters = [...body], parts = []
  for (let i = 0; i < letters.length; i += 20_000) parts.push(letters.slice(i, i + 20_000).join(''))
  return [
    'CREATE TABLE rattan_whole (part INTEGER PRIMARY KEY, text TEXT NOT NULL);',
    ...parts.map((text, i) => `INSERT INTO rattan_whole VALUES (${i}, ${quote(text)});`),
    `INSERT INTO rattan_revisions (revision, actor, operation, occurred_at, body)
SELECT ${revision + 1}, 'operator', 'store.whole', ${quote(now)}, (SELECT group_concat(text, '') FROM (SELECT text FROM rattan_whole ORDER BY part))
WHERE (SELECT MAX(revision) FROM rattan_revisions) = ${revision};`,
    'DROP TABLE rattan_whole;',
  ].join('\n')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const answer = JSON.parse(readFileSync(process.argv[2], 'utf8'))
  console.log(wholeSql(Array.isArray(answer) ? answer.flatMap(part => part.results) : answer.results))
}
