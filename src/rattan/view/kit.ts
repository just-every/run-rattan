import { activeMemberships } from '../access.ts'
import { partnerView } from '../portal/index.ts'
import { esc, money, row } from './frame.ts'
import type { Book, Context } from '../model.ts'

export function memberHome(book:Book,ctx:Context,revision:string){
  if((ctx.role!=='sales'&&ctx.role!=='finance')||!ctx.partnerId)throw Error('Choose a membership')
  const view=partnerView(book,ctx.partnerId,ctx.role,ctx.now)
  const memberships=activeMemberships(book,ctx.actor,ctx.now)
  const chooser=memberships.length>1?`<form class="bar" action="/app" method="get"><nav><select aria-label="Programme membership" name="partner">
    ${memberships.map(member=>`<option value="${esc(member.id)}"${member.id===ctx.partnerId?' selected':''}>${esc(member.name)} · ${esc(book.terms.find(term=>term.id===member.termsId)?.programme??'')}</option>`).join('')}
    </select><button>View programme</button></nav></form>`:''
  const claims=view.claims.map(c=>{
    const decisions=book.decisions.filter(d=>d.considered.includes(c.id)&&book.facts.some(f=>f.id===d.saleId&&f.mode==='live'))
    return `<details><summary>${esc(c.offering)} · ${esc(c.status.replaceAll('_',' '))}
    <small>${esc(c.kind)} · ${esc(c.occurredAt.slice(0,10))}</small></summary><div class="detail">
    ${decisions.map(d=>`<form method="post" action="/app/dispute">
    <input type="hidden" name="revision" value="${revision}"><input type="hidden" name="partnerId" value="${esc(view.partnerId)}">
    <input type="hidden" name="saleId" value="${esc(d.saleId)}"><input type="hidden" name="claimId" value="${esc(c.id)}">
    <label>Evidence for a correction<input name="evidence" required maxlength="250"></label><br><button>Record dispute</button></form>`).join('')}</div></details>`
  })
  return chooser+paper(view)+`    <div class="bar"><h2>Referrals</h2></div>${claims.length?`<p>This page names no customers. To ask which customer an entry belongs to, ${
      view.dispute?'write to '+esc(view.dispute.email):'ask your contact at the company'} and give its date.</p>`:''}${claims.join('')||'<p>No referrals yet.</p>'}
    <div class="bar"><h2>Links and materials</h2></div>
    <div class="panel"><h3>Required disclosure</h3><p>${esc(view.terms?.disclosure??'Terms unavailable')}</p>
    ${view.links.map(link=>row(link.code??'Referral link',
      // A moved link earns only under the address the company's website knows it by.
      link.sharedUrl??ctx.origin+'/r/'+encodeURIComponent(link.id))).join('')}
    ${view.materials.map(m=>{
      const content=esc(m.issues.length?m.issues.join(', '):'text' in m?m.text:m.url)
      const body=m.kind==='product_fact'&&!m.issues.length?content.replace(/\r\n?|\n/g,'<br>'):content
      return `<h3>${esc(m.title)}</h3><p>${body}</p><small>${esc(m.source)}</small>`
    }).join('')}
    ${view.dispute?row('Questions',view.dispute.email):''}</div>`
}

// The preview and the portal take the same scoped projection. No owner records enter this renderer.
export function paper(view:ReturnType<typeof partnerView>){
  const finance=view.finance
  const header=`<div class="eyebrow">Partner programme</div><h1>${esc(view.partnerName)}</h1>
    <p class="lead">${esc(view.terms?.programme??'')} · ${esc(view.terms?.offering??'')}</p>`
  if(!finance)return header+'<h2>Sales access</h2><p>Follow your submissions and see current materials.</p>'
  const {accruedCents,heldCents}=finance.earnings,{settledCents:paid,paidElsewhere}=finance.balance
  // A partner knows its customers by the day it brought them, not by the company's payment reference.
  const own=new Map(view.claims.map(c=>[c.id,c.kind+' of '+c.occurredAt.slice(0,10)]))
  const source=(l:typeof finance.items[number])=>'saleId' in l?[own.get(l.claimId!),money(l.basis!)+' '+(l.reason??'adjustment'),l.saleId]:[]
  return `<article class="panel paper">${header}
    <h2>Statement</h2>${row('Earned',money(accruedCents))}${row('On hold',money(heldCents))}
    ${row('Recorded settlements',money(paid))}${row(paidElsewhere?'Left to the earlier tool · USD':'Outstanding · USD',money(accruedCents-paid))}
    ${paidElsewhere?`<p>${esc(paidElsewhere)}</p>`:''}
    <h3>Entries</h3>${finance.items.map(l=>row([l.occurredAt.slice(0,10),...source(l)].filter(Boolean).join(' · '),money(l.cents))).join('')||'<p>No earnings yet.</p>'}
    <h3>Settlement history</h3>${finance.statements.length?'<p>Prepared means listed for payment. Settled means the company recorded the payment.</p>':''}${finance.statements.map(s=>row('Prepared · '+s.cutoff.slice(0,10),money(s.cents))+
      s.receipts.map(r=>row((r.status==='unknown'?'Outcome unknown':r.status==='returned'?'returned by the bank':r.status)+' · '+r.occurredAt.slice(0,10),money(r.cents))).join('')).join('')||
        '<p>Nothing is listed for payment yet.</p>'}</article>`
}
