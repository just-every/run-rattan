import type { Receipt } from '../model.ts'

/** What one receipt adds to the money a partner has. A bank can return a transfer after it was recorded as settled. */
export function receivedCents({ status, cents }: Pick<Receipt, 'status' | 'cents'>): number {
  return status === 'settled' ? cents : status === 'returned' ? -cents : 0
}
