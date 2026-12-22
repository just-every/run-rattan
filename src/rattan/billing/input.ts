import type { Data } from '../model.ts'

export function record(value: unknown): Data | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return
  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype === Object.prototype || prototype === null) return value as Data
}

export function fields(value: unknown, allowed: string): Data {
  const data = record(value)
  const keys = allowed.split(' ')
  const unknown = Object.keys(data ?? {}).find(key => !keys.includes(key))
  if (unknown !== undefined) throw new Error(`Unexpected billing input ${JSON.stringify(unknown.slice(0, 40))}. The fields are ${keys.join(', ')}`)
  if (!data) throw new Error(`Expected an object with ${keys.join(', ')}`)
  return data
}

export function text(value: unknown, max = 256): string | undefined {
  if (typeof value === 'string' && value.trim() && value.length <= max &&
      !/[\x00-\x1f\x7f]|whsec_|[sr]k_(?:live|test)_/i.test(value)) return value
}

export function required(value: unknown, name: string, max?: number): string {
  const result = text(value, max)
  if (!result) throw new Error(`Invalid ${name}`)
  return result
}

export function utc(value: unknown): string | undefined {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)) return
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) return
  const iso = new Date(ms).toISOString()
  if (iso.slice(0, 19) === value.slice(0, 19)) return iso
}

export function timestamp(value: unknown): string | undefined {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) ||
      value <= 0 || value >= 253402300800) return
  return new Date(value * 1000).toISOString()
}

export function money(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value
}

export function key(...parts: string[]): string {
  return JSON.stringify(parts)
}
