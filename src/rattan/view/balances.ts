import { esc, money, note } from './frame.ts'
import type { Report } from '../report/index.ts'

type Totals={gross:number,adjustments:number,paid:number,due:number,held:number}
export function balances(r:Pick<Report,'totals'|'balances'>):Totals {
  return {gross:r.totals.grossCommissionCents,adjustments:r.totals.commissionAdjustmentsCents,
    paid:r.balances.settledCents,due:r.balances.pendingCents,held:r.balances.heldCents}
}
export function card(title:string,values?:Totals,action='',intro='',link=''){
  const figure=(name:string,key:keyof Totals)=>{
    const value=values?money(values[key]):'—'
    const content=`<span>${name}</span><strong data-field="${key}"${key==='due'&&values?' data-cents="'+values.due+'"':''}>${value}</strong>`
    return link?`<a href="${link}" class="figure ${key}">${content}</a>`:`<div class="figure ${key}">${content}</div>`
  }
  return `<section class="panel balance"><h2>${esc(title)}</h2>${intro}
    ${figure('Gross commission','gross')}${figure('Adjustments','adjustments')}
    ${figure('Recorded settlements','paid')}${figure('Outstanding balance','due')}
    ${values&&values.held>0?'<p>Includes '+money(values.held)+' on hold</p>':''}
    ${action?'<div class="action">'+action+'</div>':''}</section>`
}
export const blank=(action:string)=>card('Partner statement',undefined,action)+'<p>'+note+'</p>'
