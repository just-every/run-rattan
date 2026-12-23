import type { Book } from '../../model.ts'
import { partsOf } from '../../store.ts'

/** What a call saves, list by list, in a form that can be compared between two states of the programme. */
export type Effect = Map<string, string>

// An ID the command makes up says nothing about what it does, and the next free number moves with every other entry.
const generated = /"(?:commission:\d+|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})"/g
const rows = (value: unknown): string[] => value === undefined ? [] : Array.isArray(value) ? value.map(row => JSON.stringify(row)) : [JSON.stringify(value)]

/** The records only one side has. Records that stayed are left out wherever they stand. */
function difference(before: string[], after: string[]): [gone: string[], put: string[]] {
  let start = 0, end = 0
  const shorter = Math.min(before.length, after.length)
  while (start < shorter && before[start] === after[start]) start++
  while (end < shorter - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
  const left = new Map<string, number>()
  for (const row of before.slice(start, before.length - end)) left.set(row, (left.get(row) ?? 0) + 1)
  const put = after.slice(start, after.length - end).filter(row => {
    const count = left.get(row)
    if (count) left.set(row, count - 1)
    return !count
  })
  return [[...left].flatMap(([row, count]) => Array<string>(count).fill(row)), put]
}

export function effectOf(before: Book, after: Book): Effect {
  const lists = (book: Book) => new Map(partsOf(book).map(([path, value]) => [path.join('/'), value]))
  const old = lists(before), now = lists(after), changes: [string, [string[], string[]]][] = []
  for (const name of new Set([...old.keys(), ...now.keys()])) {
    const change = difference(rows(old.get(name)), rows(now.get(name)))
    if (change[0].length || change[1].length) changes.push([name, change])
  }
  const known = new Set<string>(), names = new Map<string, string>()
  if (changes.some(([, [, put]]) => put.some(row => row.search(generated) >= 0)))
    for (const value of old.values()) for (const row of rows(value)) for (const id of row.match(generated) ?? []) known.add(id)
  const plain = (row: string) => row.replace(generated, id => {
    if (known.has(id)) return id
    if (!names.has(id)) names.set(id, `"new ${names.size + 1}"`)
    return names.get(id)!
  })
  return new Map(changes.map(([name, [gone, put]]) => [name, JSON.stringify([gone, put.map(plain)])]))
}

/** The lists in which the two calls differ. */
export const differing = (a: Effect, b: Effect) => [...new Set([...a.keys(), ...b.keys()])].filter(name => a.get(name) !== b.get(name))
