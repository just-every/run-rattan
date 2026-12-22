// Read or replace the saved programme behind the product's back.
import { current } from '../src/rattan/store.ts'

// Cloudflare D1 documents this limit for a row. The local D1 accepts larger values.
export const limit = 2_000_000
export const holdToLimit = db => db.batch(['INSERT', 'UPDATE'].map(event => db.prepare(`CREATE TRIGGER row_limit_${event} BEFORE ${event} ON rattan_revisions
  WHEN length(CAST(NEW.body AS BLOB)) + 200 > ${limit} BEGIN SELECT RAISE(ABORT, 'string or blob too big: SQLITE_TOOBIG'); END`)))

export const savedBook = async (db, revision) => (await current(db, undefined, revision)).book

// Save the chosen revisions whole, altered, under their own numbers. Each stays readable alone.
export async function rewrite(db, alter, from) {
  const { revision } = await current(db), statements = await rewritten(db, alter, from ?? revision)
  await db.batch(statements.map(({ revision, body }) =>
    db.prepare('UPDATE rattan_revisions SET body=? WHERE revision=?').bind(body, revision)))
}

async function rewritten(db, alter, from) {
  const { results } = await db.prepare('SELECT revision FROM rattan_revisions WHERE revision>=? ORDER BY revision').bind(from).all()
  return Promise.all(results.map(async ({ revision }) => {
    const book = await savedBook(db, revision)
    alter(book)
    return { revision, body: JSON.stringify(book) }
  }))
}

// The same replacement as one SQL statement, for a trigger that fires in the middle of a call.
export async function rewriteSql(db, alter) {
  const { revision } = await current(db), [{ body }] = await rewritten(db, alter, revision)
  return `UPDATE rattan_revisions SET body='${body.replaceAll("'", "''")}' WHERE revision=${revision}`
}
