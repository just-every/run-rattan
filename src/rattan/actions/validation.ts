import type { Data } from '../model.ts'

export function object(value: unknown): Data {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Expected an object')
  }
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) throw new Error('Expected a JSON object')
  return value as Data
}

export function field(data: Data, name: string): unknown {
  return Object.hasOwn(data, name) ? data[name] : undefined
}

export function text(data: Data, name: string): string {
  const value = field(data, name)
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Invalid ${name}`)
  return value
}

export function optionalText(data: Data, name: string): string | undefined {
  return field(data, name) === undefined ? undefined : text(data, name)
}

export function choice<const Choices extends readonly string[]>(
  data: Data, name: string, choices: Choices,
): Choices[number] {
  const value = text(data, name)
  if (!choices.includes(value)) throw new Error(`Invalid ${name}`)
  return value
}

export function strings(data: Data, name: string): string[] {
  const value = field(data, name)
  if (!Array.isArray(value)) throw new Error(`Invalid ${name}`)
  const items = Array.from(value, (item: unknown) => text({ item }, 'item'))
  if (new Set(items).size !== items.length) throw new Error(`Duplicate ${name}`)
  return items
}

export function utc(data: Data, name: string): string {
  const value = text(data, name)
  const time = Date.parse(value)
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value) ||
      !Number.isFinite(time)) throw new Error(`Invalid ${name}`)
  const canonical = new Date(time).toISOString()
  if (canonical.slice(0, 19) !== value.slice(0, 19)) throw new Error(`Invalid ${name}`)
  return canonical
}

export function inputFields(value: unknown, names: readonly string[]): Data {
  const data = object(value)
  if (Object.keys(data).some(name => !names.includes(name))) throw new Error('Unexpected action input field')
  return data
}

export function sameRecord(left: Data, right: Data): boolean {
  const canonical = (record: Data) => JSON.stringify(record, (_key: string, value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value
    const row = value as Data
    return Object.fromEntries(Object.keys(row).sort().map(key => [key, row[key]]))
  })
  return canonical(left) === canonical(right)
}
