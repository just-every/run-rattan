/**
 * The company takes back an offer nobody accepted. The offer closes at once, and its record keeps
 * the day it would have been open until.
 */
import type { Book, Data } from '../model.ts'
import { append, records, required, type Invite, type Withdrawal } from './records.ts'

export const withdrawal = (book: Book, inviteId: string): Withdrawal | undefined =>
  records(book).find((entry): entry is Withdrawal => entry.kind === 'withdrawal' && entry.inviteId === inviteId)

export function withdrawInvite(book: Book, invite: Invite, status: string, input: Data, actor: string, at: string): void {
  if (input.withdraw !== true || Object.keys(input).some(key => !['id', 'withdraw', 'evidence'].includes(key))) {
    throw new Error('To withdraw an offer send only id, withdraw true and evidence')
  }
  const evidence = required(input.evidence, 'evidence')
  if (status === 'withdrawn') return
  if (status === 'accepted') throw new Error('This offer was accepted, so it can no longer be withdrawn. To end the membership use partner.set_membership with endedAt')
  if (status !== 'open' && status !== 'revoked') throw new Error(`This offer is already closed (${status}), so there is nothing to withdraw`)
  append(book, { kind: 'withdrawal', inviteId: invite.id, expiresAt: invite.expiresAt, actor, at, evidence })
  // A version that does not know withdrawals still reads the offer as closed.
  invite.expiresAt = at
}
