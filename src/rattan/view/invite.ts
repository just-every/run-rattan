import { row, esc, date } from './frame.ts'
import { offerTerms } from './offer-terms.ts'
import type { Terms } from '../model.ts'

export function invite(offer:{name:string;terms:Terms;status:string;keepsPresentCustomers:boolean;expiresAt:string|null;acceptedAt:string|null},revision:string) {
  const t=offer.terms
  const actionable=!offer.acceptedAt&&(offer.status==='open'||offer.status==='approved')
  const detail=offer.acceptedAt?'The acceptance receipt records the version you agreed to.':
    actionable?'Only the named recipient can accept this version.':'This offer cannot be accepted. Ask the programme agent for the current offer.'
  return `<section class="narrow"><div class="eyebrow">Partner invitation · ${esc(offer.status)}</div>
    <h1>${esc(offer.name)}</h1><p>${esc(detail)}</p>
    <div class="panel">${offer.keepsPresentCustomers?row('Customers you already brought','They keep your present terms. This version counts for customers you bring after you accept it'):''}
    ${offerTerms(t)}
    ${offer.expiresAt?row('Invitation expires',date(offer.expiresAt)):''}
    ${offer.acceptedAt?row('Accepted',date(offer.acceptedAt)):''}</div>
    ${actionable?`<form method="post"><input type="hidden" name="revision" value="${revision}"><input type="hidden" name="termsId" value="${esc(t.id)}"><br><button>Accept this version</button></form>`:''}</section>`
}
