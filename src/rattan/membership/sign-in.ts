import branding from '../../branding.json' with { type: 'json' }
import type { Book } from '../model.ts'
import { deliveryHistory, inviteStatus, localInvitation } from './index.ts'
import { localAddress, noContact, records } from './records.ts'

// An offer names its recipient. Only native accounts establish whether that
// person can sign in to read it. Reading this grants nothing.
export type SignIn = 'active' | 'invited' | 'lapsed' | 'inactive' | 'none'

/** link names the newest sign-in link made for this person, used or not. It opens nothing. */
export interface Access { status: SignIn; link: string | null }

export async function signInStatus(db: D1Database, email: string, now: string): Promise<Access> {
  const row = await db.prepare(`SELECT status, EXISTS(SELECT 1 FROM oa_tokens t WHERE t.operator_id=o.id AND t.kind='invite'
    AND t.operator_version=o.version AND t.consumed_at IS NULL AND t.revoked_at IS NULL AND t.expires_at>?) AS live,
    (SELECT t.id FROM oa_tokens t WHERE t.operator_id=o.id AND t.kind='invite' ORDER BY t.rowid DESC LIMIT 1) AS link
    FROM oa_operators o WHERE email=?`).bind(Date.parse(now), email).first<{ status: SignIn; live: number; link: string | null }>()
  if (!row) return { status: 'none', link: null }
  // The person still cannot sign in, and the owner sees that their first press did work.
  return { status: row.status === 'invited' && !row.live ? 'lapsed' : row.status, link: row.link }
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
  const { status } = await signInStatus(db, invite.email, now)
  if (localAddress(invite.url)) return { inviteId: invite.id, status, next: localInvitation }
  const page = origin + '/app/partners'
  const check = 'Check again with rattan.partner.read and data.inviteId.'
  const delivered = deliveryHistory(book, invite.id).at(-1)?.status
  const next = {
    active: delivered === 'failed' ? 'The recipient can sign in. The recorded delivery failed, so prepare a new offer with resendOf set to this id.'
      : delivered ? `The recipient can sign in. The delivery of this offer is recorded as ${delivered}, so it ${delivered === 'sent' ? 'was' : 'may have been'} sent. Do not deliver it again. ` +
        (delivered === 'sent' ? 'They sign in and accept in person.' : 'Look for it at the sending service, record what you find with the same id as sent or failed, and tell the owner.')
      : 'The recipient can sign in. First record deliveryStatus unknown with evidence naming the channel, so that nobody else sends it too. Then deliver the offer link once through the permitted channel and record sent or failed. They sign in and accept in person.',
    invited: `The recipient has an unused sign-in link that opens this offer. They use it and accept in person. If it was lost, the owner can make another at ${page}. ${check}`,
    lapsed: `A sign-in link was made for the recipient and not used in time. Ask whether they still want to join. The owner can make a new one at ${page}. ${check}`,
    none: `The recipient cannot sign in yet, so the offer link stops at the sign-in page. Ask the owner to open ${page} and choose Give sign-in access on this offer. This mails the recipient a link to the offer, or shows the owner one link to pass on when mail is off. That mail comes from Rattan's sender address with the subject “You're invited to ${branding.name}”. The text under delivery is for a message you send yourself. If you announce the mail, name this subject. ${check}`,
    inactive: `Sign-in is turned off for this recipient. Ask the owner whether to restore it before delivering the offer. ${check}`,
  }[status]
  return { inviteId: invite.id, status, next }
}
