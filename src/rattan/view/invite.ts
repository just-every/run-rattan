import { row, esc, money } from './frame.ts'
import type { Terms } from '../model.ts'

export function invite(offer:{name:string;terms:Terms;status:string;expiresAt:string|null;acceptedAt:string|null},revision:number) {
  const t=offer.terms
  const actionable=!offer.acceptedAt&&(offer.status==='open'||offer.status==='approved')
  const detail=offer.acceptedAt?'The acceptance receipt records the version you agreed to.':
    actionable?'Only the named recipient can accept this version.':'This offer cannot be accepted. Ask the programme agent for the current offer.'
  return `<section class="narrow"><div class="eyebrow">Partner invitation · ${esc(offer.status)}</div>
    <h1>${esc(offer.name)}</h1><p>${esc(detail)}</p>
    <div class="panel">${Object.entries(t).map(([name,value])=>row(name==='rateBps'?'Commission':name.replace(/([A-Z])/g,' $1').toLowerCase(),name==='rateBps'?Number(value)/100+'%':['bounty','minimum'].includes(name)?money(Number(value)):value)).join('')}
    ${offer.expiresAt?row('Invitation expires',offer.expiresAt):''}
    ${offer.acceptedAt?row('Accepted',offer.acceptedAt):''}</div>
    ${actionable?`<form method="post"><input type="hidden" name="revision" value="${revision}"><input type="hidden" name="termsId" value="${esc(t.id)}"><br><button>Accept this version</button></form>`:''}</section>`
}
