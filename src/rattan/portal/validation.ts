export function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

export function text(value: unknown, field: string): string {
  if (!nonempty(value)) throw new Error(`Invalid ${field}`)
  return value
}

export function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

export function identifier(value: unknown, field: string): string {
  if (!isId(value)) throw new Error(`Invalid ${field}`)
  return value
}

export function optionalId(value: unknown, field: string): string | undefined {
  return value === undefined ? undefined : identifier(value, field)
}

export function millis(value: unknown): number {
  if (typeof value !== 'string') return NaN
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?(?:Z|\+00:00)$/.exec(value)
  if (!match) return NaN

  const time = Date.parse(value)
  const canonical = `${match[1]}.${(match[2] ?? '').padEnd(3, '0')}Z`
  return Number.isFinite(time) && new Date(time).toISOString() === canonical ? time : NaN
}

export function date(value: unknown, field: string): string {
  if (typeof value !== 'string' || !Number.isFinite(millis(value))) {
    throw new Error(`Invalid ${field}`)
  }
  return value
}

export function isHttpsUrl(value: unknown): value is string {
  if (!nonempty(value) || !/^https:\/\//i.test(value) || /[\s\\\u0000-\u001f\u007f]/u.test(value)) {
    return false
  }
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password
  } catch {
    return false
  }
}

export function httpsUrl(value: unknown, field: string): string {
  if (!isHttpsUrl(value)) throw new Error(`Invalid ${field}`)
  return value
}
