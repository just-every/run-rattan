import { activeMemberships } from '../access.ts'
import { partnerView } from '../portal/index.ts'
import { esc, money, row } from './frame.ts'
import type { Book, Context } from '../model.ts'

export function memberHome(book:Book,ctx:Context,revision:number){
  if(ctx.role==='owner'||!ctx.partnerId)throw Error('Choose a membership')
  const view=partnerView(book,ctx.partnerId,ctx.role,ctx.now)
  const memberships=activeMemberships(book,ctx.actor,ctx.now)
  const chooser=memberships.length>1?`<form class="bar" action="/app" method="get"><nav><select aria-label="Programme membership" name="partner">
    ${memberships.map(member=>`<option value="${esc(member.id)}"${member.id===ctx.partnerId?' selected':''}>${esc(member.name)} · ${esc(book.terms.find(term=>term.id===member.termsId)?.programme??'')}</option>`).join('')}
    </select><button>View programme</button></nav></form>`:''
  const finance=view.finance
  const available=finance?finance.earnings.accruedCents-finance.statements.flatMap(s=>s.receipts)
    .filter(r=>r.status==='settled').reduce((sum,r)=>sum+r.cents,0):0
  const claims=view.claims.map(c=>{
    const decisions=book.decisions.filter(d=>d.considered.includes(c.id)&&book.facts.some(f=>f.id===d.saleId&&f.mode==='live'))
    return `<details><summary>${esc(c.offering)} · ${esc(c.status.replaceAll('_',' '))}</summary><div class="detail">
    ${row(c.kind,c.occurredAt.slice(0,10))}
    ${decisions.map(d=>`<form method="post" action="/app/dispute">
    <input type="hidden" name="revision" value="${revision}"><input type="hidden" name="partnerId" value="${esc(view.partnerId)}">
    <input type="hidden" name="saleId" value="${esc(d.saleId)}"><input type="hidden" name="claimId" value="${esc(c.id)}">
    <label>Evidence for a correction<input name="evidence" required maxlength="250"></label><br><button>Record dispute</button></form>`).join('')}</div></details>`
  })
  return chooser+`<section class="hero"><div><div class="eyebrow">Partner programme</div><h1>${esc(view.partnerName)}</h1>
    <p>${esc(view.terms?.programme??'')} · ${esc(view.terms?.offering??'')}</p></div>
    <div class="panel">${finance?`<div class="eyebrow">Outstanding · USD</div><div class="amount">${money(available)}</div>
      ${row('Earned',money(finance.earnings.accruedCents))}${row('On hold',money(finance.earnings.heldCents))}`:
      '<h2>Sales access</h2><p>Follow your submissions and see current materials.</p>'}</div></section>
    ${finance?`<h2>Statement</h2><div class="panel">${finance.items.map(line=>row(line.occurredAt.slice(0,10)+
      ('saleId' in line?' · '+line.saleId+' · '+money(line.basis!)+' basis':''),money(line.cents))).join('')||'<p>No earnings yet.</p>'}
      ${finance.statements.flatMap(batch=>batch.receipts.map(r=>row(r.status+' · '+r.occurredAt.slice(0,10),money(r.cents)))).join('')}</div>`:''}
    <div class="bar"><h2>Referrals</h2></div>${claims.join('')||'<p>No referrals yet.</p>'}
    <div class="bar"><h2>Links and materials</h2></div>
    <div class="panel"><h3>Required disclosure</h3><p>${esc(view.terms?.disclosure??'Terms unavailable')}</p>
    ${view.links.map(link=>row(link.code??'Referral link',ctx.origin+'/r/'+encodeURIComponent(link.id))).join('')}
    ${view.materials.map(m=>`<h3>${esc(m.title)}</h3><p>${esc(m.issues.length?m.issues.join(', '):'text' in m?m.text:m.url)}</p><small>${esc(m.source)}</small>`).join('')}
    ${view.dispute?row('Questions',view.dispute.email):''}</div>`
}
