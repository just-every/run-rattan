import branding from '../../branding.json' with { type: 'json' }
import type { Book } from '../model.ts'
import { inviteStatus, localInvitation } from './index.ts'
import { localAddress, noContact, records } from './records.ts'

// An offer names its recipient. Only native accounts establish whether that
// person can sign in to read it. Reading this grants nothing.
export type SignIn = 'active' | 'invited' | 'lapsed' | 'inactive' | 'none'

export async function signInStatus(db: D1Database, email: string, now: string): Promise<SignIn> {
  const row = await db.prepare(`SELECT status, EXISTS(SELECT 1 FROM oa_tokens t WHERE t.operator_id=o.id AND t.kind='invite'
    AND t.operator_version=o.version AND t.consumed_at IS NULL AND t.revoked_at IS NULL AND t.expires_at>?) AS live
    FROM oa_operators o WHERE email=?`).bind(Date.parse(now), email).first<{ status: SignIn; live: number }>()
  if (!row) return 'none'
  // The person still cannot sign in, and the owner sees that their first press did work.
  return row.status === 'invited' && !row.live ? 'lapsed' : row.status
}

export function openInvite(book: Book, id: unknown, now: string) {
  const entry = records(book).find(entry => entry.kind === 'invite' && entry.id === id)
  if (entry?.kind !== 'invite') return undefined
  // An offer made before the person asked for no contact is not delivered, and gives no sign-in mail.
  if (noContact(book, entry.partnerId, entry.email)) return undefined
  // Later memberships can contradict an offer. Nobody can accept it, so it opens nothing.
  try { return inviteStatus(book, entry, now) === 'open' ? entry : undefined } catch { return undefined }
}

/** What the company's agent needs before it delivers an open offer. */
export async function recipientSignIn(db: D1Database, book: Book, id: unknown, origin: string, now: string) {
  const invite = openInvite(book, id, now)
  if (!invite) return undefined
  const status = await signInStatus(db, invite.email, now)
  if (localAddress(invite.url)) return { inviteId: invite.id, status, next: localInvitation }
  const page = origin + '/app/partners'
  const check = 'Check again with rattan.partner.read and data.inviteId.'
  const next = {
    active: 'The recipient can sign in. Deliver the offer link through the permitted channel. They sign in and accept in person.',
    invited: `The recipient has an unused sign-in link that opens this offer. They use it and accept in person. If it was lost, the owner can make another at ${page}. ${check}`,
    lapsed: `The recipient was mailed a sign-in link and did not use it in time. Ask whether they still want to join. The owner can make a new one at ${page}. ${check}`,
    none: `The recipient cannot sign in yet, so the offer link stops at the sign-in page. Ask the owner to open ${page} and choose Give sign-in access on this offer. This mails the recipient a link to the offer, or shows the owner one link to pass on when mail is off. That mail comes from Rattan's sender address with the subject “You're invited to ${branding.name}”. The text under delivery is for a message you send yourself. If you announce the mail, name this subject. ${check}`,
    inactive: `Sign-in is turned off for this recipient. Ask the owner whether to restore it before delivering the offer. ${check}`,
  }[status]
  return { inviteId: invite.id, status, next }
}
