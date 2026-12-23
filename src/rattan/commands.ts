import { isCompany, requireCompany } from './access.ts'
import { drafts } from './programme/drafts.ts'
import { manySales } from './many-sales.ts'
import { shadow } from './shadow.ts'
import { prepare, receipt, exportStatement } from './settlement.ts'
import { observe } from './tracking/evidence.ts'
import type { Commands } from './model.ts'
import { commands as programme } from './programme/index.ts'
import { commands as membership } from './membership/index.ts'
import { commands as portal } from './portal/index.ts'
import { commands as tracking } from './tracking/index.ts'
import { commands as claims } from './claims/index.ts'
import { commands as decision } from './decision/index.ts'
import { commands as billing } from './billing/index.ts'
import { commands as commission } from './commission/index.ts'
import { commands as payout } from './payout/index.ts'
import { commands as report } from './report/index.ts'
import { commands as migration } from './migration/index.ts'
import { commands as actions } from './actions/index.ts'

export const commands:Commands={
  ...drafts,...programme,...membership,...portal,...tracking,...claims,...decision,...billing,...commission,
  ...payout,...report,...migration,...actions,
  'payout.prepare':prepare,'payout.export':exportStatement,'payout.record_receipts':receipt,
  'claim.reconcile_shadow':shadow,
  'tracking.observe':observe,
  'tracking.inspect':manySales(tracking['tracking.inspect']!),
  'claim.resolve':manySales(decision['claim.resolve']!),
  // The storage envelope supplies the revision from the same snapshot.
  'workspace.revision':(_book,input,ctx)=>{
    if(!isCompany(ctx)||Object.keys(input).length)throw Error('Company revision check requires no filters')
    return {}
  },
  'workspace.read':(book,_input,ctx)=>{
    requireCompany(ctx)
    // Shops name a partner sale by its code, so list the code beside the sale.
    const codes=new Map(book.extra['tracking.checkouts']?.map(c=>[c.saleId,c.code]))
    return {
      programmes:book.terms.map(({id,programme,track})=>({id,programme,track})),
      partners:book.partners.map(({id,name})=>({id,name})),
      sales:book.facts.filter(f=>f.kind==='sale').map(({id,mode})=>({id,mode,...codes.get(id)?{code:codes.get(id)}:{}})),
      unresolved:book.decisions.filter(d=>!d.claimId).map(d=>d.saleId),
      batches:book.batches.map(b=>b.id)
    }
  }
}
