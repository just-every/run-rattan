import type { Receipt } from '../model.ts'

/**
 * The earliest time a receipt can have. Money can leave before its statement is
 * written, but never before the cutoff the statement covers.
 */
export function earliest(status: Receipt['status'], cutoff: string, preparedAt: string): string {
  return status === 'settled' || status === 'returned' ? cutoff : preparedAt
}

/** What one receipt adds to the money a partner has. A bank can return a transfer after it was recorded as settled. */
export function receivedCents({ status, cents }: Pick<Receipt, 'status' | 'cents'>): number {
  return status === 'settled' ? cents : status === 'returned' ? -cents : 0
}
