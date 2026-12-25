import { type Bindings, operatorAuth } from '../auth.server.ts'
import { openInvite, signInStatus } from './membership/sign-in.ts'
import type { Invite } from './membership/records.ts'
import type { Book } from './model.ts'
import { Conflict } from './store.ts'
import { refused, type Given } from './view/access.ts'

/** Lets the people of these open offers sign in, one after the other. One refusal stops only its own offer.
 * links are the ones the owner's page already knew. A newer one means that this press, or another, may have mailed the person. */
export async function giveAccess(request: Request, env: Bindings, book: Book, inviteIds: string[], links: string[], now: string): Promise<Given[]> {
  if (!inviteIds.length) throw new Error('No offer was chosen. Reopen Partners and choose at least one.')
  const given: Given[] = [], mailed = new Set<string>()
  for (const id of new Set(inviteIds)) {
    const offer = openInvite(book, id, now)
    try {
      if (!offer) throw new Conflict('This offer is no longer open. Reopen Partners before continuing.')
      // A second link would switch off the first one, and one is enough for every offer of this address.
      if (mailed.has(offer.email)) throw new Conflict('This address already got its link with the offer above. Once signed in, they open this offer from its own address.')
      const access = await giveOne(request, env, offer, links, now)
      mailed.add(offer.email)
      given.push({ offer, access })
    } catch (problem) {
      if (inviteIds.length === 1) throw problem
      given.push({ offer: offer ?? { name: id, email: '' }, problem: (problem as Error).message })
    }
  }
  return given
}

async function giveOne(request: Request, env: Bindings, offer: Invite, links: string[], now: string) {
  // The native invitation would renew a cancelled account. Access that was turned off stays off here.
  const { status, link } = await signInStatus(env.DB, offer.email, now)
  if (status === 'active' || status === 'inactive') {
    throw new Conflict(status === 'active'
      ? 'This person can already sign in. Reopen Partners before continuing.'
      : 'Sign-in is turned off for this person. An offer cannot turn it back on.')
  }
  if (link && !links.includes(link)) {
    throw new Conflict('A sign-in link was already made for this person after this page was opened, and it may have been mailed. Nothing was sent now. Look at the mail service or ask them before you make another on Partners.')
  }
  // The native invitation checks the owner's own session, limits and address rules.
  return operatorAuth(env).invite(request, { email: offer.email, displayName: offer.name,
    returnTo: '/partner/invitations?' + new URLSearchParams({ inviteId: offer.id }) }).catch(error => { throw refused(error) })
}
