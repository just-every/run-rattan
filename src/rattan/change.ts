// What one revision did to the programme. A path alone removes a key, a path
// and a value set it, and a path with a place, a count and items changes a list.
type Path = (string | number)[]
export type Change = [Path] | [Path, unknown] | [Path, number, number, unknown[]]
type Fields = Record<string, unknown>

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null
// JSON leaves undefined fields out, so they are not part of the saved programme.
const keysOf = (value: object) => Object.keys(value).filter(key => (value as Fields)[key] !== undefined)

// Field order counts: revision references are taken over the saved text.
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!isObject(a) || !isObject(b) || Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((item, i) => same(item, (b as unknown[])[i]))
  const keys = keysOf(a), others = keysOf(b)
  return keys.length === others.length && keys.every((key, i) => key === others[i] && same((a as Fields)[key], (b as Fields)[key]))
}

function* fields(path: Path, before: Fields, after: Fields): Generator<Change> {
  const old = keysOf(before), next = keysOf(after)
  const kept = old.filter(key => after[key] !== undefined)
  if (kept.some((key, i) => key !== next[i])) return yield [path, after]
  for (const key of old) if (after[key] === undefined) yield [[...path, key]]
  for (const key of next) {
    if (before[key] === undefined) yield [[...path, key], after[key]]
    else yield* compare([...path, key], before[key], after[key])
  }
}

// Most lists only grow, but billing facts keep sales ahead of refunds. Match the
// records that stayed, so a payment never saves every later record again.
function* list(path: Path, before: unknown[], after: unknown[]): Generator<Change> {
  let start = 0, end = 0
  const shorter = Math.min(before.length, after.length)
  while (start < shorter && same(before[start], after[start])) start++
  while (end < shorter - start && same(before[before.length - 1 - end], after[after.length - 1 - end])) end++
  const oldEnd = before.length - end, newEnd = after.length - end
  const places = new Map<string, number[]>()
  if (start < newEnd) for (let i = start; i < oldEnd; i++) {
    const text = JSON.stringify(before[i]), found = places.get(text)
    if (found) found.push(i)
    else places.set(text, [i])
  }
  let from = start, to = start
  for (let i = start; i <= newEnd; i++) {
    const match = i === newEnd ? oldEnd : places.get(JSON.stringify(after[i]))?.find(place => place >= from)
    if (match === undefined) continue
    // Records that changed in place come first, then the ones added or removed.
    const edited = Math.min(match - from, i - to)
    for (let n = 0; n < edited; n++) yield* compare([...path, to + n], before[from + n], after[to + n])
    if (match - from !== i - to) yield [path, to + edited, match - from - edited, after.slice(to + edited, i)]
    from = match + 1
    to = i + 1
  }
}

function* compare(path: Path, before: unknown, after: unknown): Generator<Change> {
  if (same(before, after)) return
  if (Array.isArray(before) && Array.isArray(after)) yield* list(path, before, after)
  else if (isObject(before) && isObject(after) && !Array.isArray(before) && !Array.isArray(after)) {
    yield* fields(path, before as Fields, after as Fields)
  } else yield [path, after]
}

/** What turns before into after, for a whole programme or one list of it. */
export const changesBetween = (before: unknown, after: unknown) => [...compare([], before, after)]
export const under = (path: Path, [inside, ...rest]: Change) => [[...path, ...inside], ...rest] as Change

export function applyChanges<T>(target: T, changes: Change[]): T {
  for (const change of changes) {
    const [path, value] = change
    if (!path.length && change.length === 2) { target = value as T; continue }
    let holder: any = target
    const depth = change.length === 4 ? path.length : path.length - 1
    for (let i = 0; i < depth; i++) holder = holder[path[i]!]
    if (change.length === 4) {
      // A long list exceeds the arguments one call can take.
      const [, at, count, items] = change
      if (items.length < 1000) holder.splice(at, count, ...items)
      else {
        const rest = holder.splice(at).slice(count)
        for (const item of items) holder.push(item)
        for (const item of rest) holder.push(item)
      }
    } else if (change.length === 1) delete holder[path[depth]!]
    else holder[path[depth]!] = value
  }
  return target
}

// D1 refuses a value over 2,000,000 bytes. Stay well inside it, whatever one call adds.
const partBytes = 1_000_000
const size = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

function* pieces(change: Change): Generator<Change> {
  if (size(change) <= partBytes) return yield change
  const [path] = change
  if (change.length === 4 && change[3].length > 1) {
    const [, at, count, items] = change, half = items.length >> 1
    yield* pieces([path, at, count, items.slice(0, half)])
    return yield* pieces([path, at + half, 0, items.slice(half)])
  }
  const value = change.length === 4 ? change[3][0] : change[1]
  if (!isObject(value)) throw Error('One value in this change is too large to save')
  const inside = change.length === 4 ? [...path, change[1]] : path
  const empty = Array.isArray(value) ? [] : {}
  yield change.length === 4 ? [path, change[1], change[2], [empty]] : [path, empty]
  if (Array.isArray(value)) yield* pieces([inside, 0, 0, value])
  else for (const key of keysOf(value)) yield* pieces([[...inside, key], (value as Fields)[key]])
}

/** Group changes, in order, into lists that each fit one row. */
export function inParts(changes: Change[]): Change[][] {
  const parts: Change[][] = [[]]
  let used = 0
  for (const change of changes.flatMap(change => [...pieces(change)])) {
    const bytes = size(change)
    if (used && used + bytes > partBytes) { parts.push([]); used = 0 }
    parts.at(-1)!.push(change)
    used += bytes
  }
  return parts
}
