import type { Data } from '../model.ts'

export function fields(input: Data, allowed: readonly string[]): void {
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) throw new Error('Unexpected input field')
  }
}

export function value(input: Data, key: string): unknown {
  return Object.hasOwn(input, key) ? input[key] : undefined
}

export function text(input: Data, key: string): string {
  const field = value(input, key)
  if (typeof field !== 'string' || !field.trim()) throw new Error(`${key} is required`)
  return field
}

export function email(input: Data, key: string): string {
  const address = text(input, key)
  const mailbox = /^[^\s@<>(),;:"\\]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i
  if (!mailbox.test(address)) {
    throw new Error(`${key} must be an email`)
  }
  return address
}

export function utc(input: Data, key: string): string {
  const iso = text(input, key)
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,3}))?Z$/.exec(iso)
  const time = Date.parse(iso)
  if (!match || !Number.isFinite(time) ||
      new Date(time).toISOString() !== `${match[1]}.${(match[2] ?? '').padEnd(3, '0')}Z`) {
    throw new Error(`${key} must be an ISO UTC date and time`)
  }
  return iso
}

export function observedAt(input: Data, key: string, now: string): string {
  const iso = utc(input, key)
  if (Date.parse(iso) > Date.parse(now)) throw new Error(`${key} is in the future`)
  return iso
}

export function choice<const T extends string>(input: Data, key: string, allowed: readonly T[]): T {
  const selection = allowed.find(option => option === value(input, key))
  if (selection === undefined) throw new Error(`${key} is invalid`)
  return selection
}

export function sameFields(saved: Data, input: Data): boolean {
  return Object.entries(input).every(([key, field]) => Object.is(value(saved, key), field))
}
