import { esc, money, note } from './frame.ts'
import { wentBack } from '../migration/went-back.ts'
import type { Book } from '../model.ts'
import type { Report } from '../report/index.ts'

// back: the programme returned to its old tool, which pays what is still due.
type Totals={gross:number,adjustments:number,paid:number,due:number,held:number,back?:boolean}
export const backNote='This programme went back to its old tool, which pays what is still owed. Nothing more is payable here.'
/** How much of a total the old tool pays, in words, or nothing. */
export function leftNote(book:Book,report:Pick<Report,'byPartner'|'mode'>){
  const cents=report.mode!=='live'?0:report.byPartner.reduce((n,r)=>n+(wentBack(book,r.partnerId)?Math.max(0,r.balances.pendingCents):0),0)
  return cents?`<p>The old tool pays ${money(cents)} of the outstanding balance. It is not payable here.</p>`:''
}
export function balances(r:Pick<Report,'totals'|'balances'>):Totals {
  // A last payment by hand can cover commission still in its waiting time. Nothing is on hold once nothing is due.
  const due=r.balances.pendingCents,held=r.balances.heldCents
  return {gross:r.totals.grossCommissionCents,adjustments:r.totals.commissionAdjustmentsCents,
    paid:r.balances.settledCents,due,held:due===0&&r.balances.settledCents>0?0:held}
}
export function card(title:string,values?:Totals,action='',intro='',link=''){
  const figure=(name:string,key:'gross'|'adjustments'|'paid'|'due')=>{
    const value=values?money(values[key]):'—'
    const content=`<span>${name}</span><strong data-field="${key}"${key==='due'&&values?' data-cents="'+values.due+'"':''}>${value}</strong>`
    return link?`<a href="${link}" class="figure ${key}">${content}</a>`:`<div class="figure ${key}">${content}</div>`
  }
  return `<section class="panel balance"><h2>${esc(title)}</h2>${intro}
    ${figure('Gross commission','gross')}${figure('Adjustments','adjustments')}
    ${figure('Recorded settlements','paid')}${figure(values?.back?'Left to the old tool':'Outstanding balance','due')}
    ${values&&values.held>0?'<p>Includes '+money(values.held)+' on hold</p>':''}
    ${action?'<div class="action">'+action+'</div>':''}</section>`
}
export const blank=(action:string)=>card('Partner statement',undefined,action)+'<p>'+note+'</p>'
