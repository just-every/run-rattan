import type { Data } from '../model.ts'
import { record, text, timestamp, utc } from './input.ts'

export type StripeScope = {
  sourceId: string
  provider: 'stripe'
  account: string
  mode: 'test' | 'live'
  endpoint: 'direct' | 'connect'
  prices: { priceId: string; offering: string | null }[]
}

export type StripeWebhook = {
  sourceId: string
  body: Uint8Array | string
  signature: string
  secret: string
  now: string
}

export type VerifiedEvent = {
  id: string
  type: string
  occurredAt: string
  objectId: string
  object: Data
}

export async function verify(
  scope: StripeScope,
  request: StripeWebhook,
): Promise<{ ok: true; event: VerifiedEvent } | { ok: false; reason: string }> {
  const { body, signature, secret } = request
  const now = utc(request.now)
  if (!now || typeof signature !== 'string' || signature.length > 4096 ||
      typeof secret !== 'string' || !secret || secret.length > 1024 ||
      !(typeof body === 'string' || body instanceof Uint8Array) || body.length > 1048576) {
    return { ok: false, reason: 'invalid_webhook_input' }
  }

  const parts = signature.split(',').map(part => part.trim().split('='))
  const times = parts.filter(([name]) => name === 't')
  if (times.length !== 1 || times[0].length !== 2 || !/^[1-9]\d{0,11}$/.test(times[0][1])) {
    return { ok: false, reason: 'invalid_signature' }
  }
  const signedAt = Number(times[0][1])
  const signatures = parts.filter(([name, value, rest]) =>
    name === 'v1' && rest === undefined && /^[0-9a-f]{64}$/i.test(value))
  if (signatures.length === 0 || signatures.length > 16) {
    return { ok: false, reason: 'invalid_signature' }
  }

  const encoder = new TextEncoder()
  const raw = typeof body === 'string' ? encoder.encode(body) : new Uint8Array(body)
  if (raw.length > 1048576) return { ok: false, reason: 'invalid_webhook_input' }

  const prefix = encoder.encode(`${signedAt}.`)
  const payload = new Uint8Array(prefix.length + raw.length)
  payload.set(prefix)
  payload.set(raw, prefix.length)
  const algorithm = { name: 'HMAC', hash: 'SHA-256' }
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), algorithm, false, ['verify'])
  const matches = await Promise.all(signatures.map(([, hex]) => {
    const bytes = new Uint8Array(32)
    for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.slice(2 * i, 2 * i + 2), 16)
    return crypto.subtle.verify('HMAC', key, bytes, payload)
  }))
  if (!matches.some(Boolean)) return { ok: false, reason: 'invalid_signature' }
  if (Math.abs(Date.parse(now) / 1000 - signedAt) > 300) {
    return { ok: false, reason: 'stale_signature' }
  }

  let event: Data | undefined
  try {
    event = record(JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw)))
  } catch {
    return { ok: false, reason: 'invalid_event' }
  }
  if (!event || event.object !== 'event') return { ok: false, reason: 'invalid_event' }

  const object = record(record(event.data)?.object)
  if (event.livemode !== (scope.mode === 'live') ||
      (event.account !== scope.account && !(event.account == null && scope.endpoint === 'direct')) ||
      event.context != null || (object?.livemode !== undefined && object.livemode !== event.livemode)) {
    return { ok: false, reason: 'scope_mismatch' }
  }
  const id = text(event.id)
  const type = text(event.type)
  const occurredAt = timestamp(event.created)
  const objectId = text(object?.id)
  if (!id || !type || !occurredAt || !object || !objectId || Number(event.created) > signedAt + 300) {
    return { ok: false, reason: 'invalid_event' }
  }
  return { ok: true, event: { id, type, occurredAt, objectId, object } }
}
