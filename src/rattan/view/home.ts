import { planning } from './planning.ts'
import { programmeDrafts } from '../programme/drafts.ts'
import { memberHome } from './kit.ts'
import type { Book, Context, Fact, Partner } from '../model.ts'
import { statement } from './statement.ts'
import { esc } from './frame.ts'

export function home(book:Book,ctx:Context,url:URL,revision:number|string) {
  const owner=ctx.role==='owner'
  if(!owner)return memberHome(book,ctx,String(revision))
  const partners=book.partners
  const proposals=programmeDrafts(book)
  if(!partners.length)return planning(proposals.slice().reverse())
  const drafts=`<div class="bar"><a href="/app/drafts">Programme drafts (${proposals.length})</a><small>Private to owners</small></div>`
  const selected=url.searchParams.get('partner')??partners[0].id
  const partner=partners.find(p=>p.id===selected)
  if(!partner)throw Error('Unknown membership')
  const mode=(url.searchParams.get('mode')??book.lines.find(l=>l.partnerId===partner.id)?.mode??'shadow') as Fact['mode']
  if(!['shadow','test','live'].includes(mode))throw Error('Unknown mode')
  // Native options collapse whitespace. Lead with the membership ID so long names can't hide it.
  const nameKey=(p:Partner)=>p.name.normalize().trim().replace(/\s+/g,' ')
  const seen=new Set<string>(),shared=new Set<string>()
  for(const p of partners){
    const name=nameKey(p)
    if(seen.has(name))shared.add(name)
    seen.add(name)
  }
  const label=(p:Partner)=>shared.has(nameKey(p))?p.id+' · '+p.name:p.name
  const options=(items:string[],active:string)=>items.map(v=>`<option${v===active?' selected':''}>${esc(v)}</option>`).join('')
  const choose=`<form class="bar" method="get" action="/app"><nav class="statement-picker"><select aria-label="Partner" name="partner">${partners.map(p=>`<option value="${esc(p.id)}"${selected===p.id?' selected':''}>${esc(label(p))}</option>`).join('')}</select>
    <select aria-label="Mode" name="mode">${options(['shadow','test','live'],mode)}</select><button>View</button></nav>
    ${owner?'<a href="/app/import">Reconcile another sale</a>':''}</form>`
  const claims=book.claims.filter(c=>c.partnerId===partner.id)
  return drafts+choose+statement(book,partner,mode,ctx,Number(revision),label(partner))+
    `<div class="bar"><h2>Referral history</h2></div>${claims.map(c=>`<details><summary>${esc(c.kind)} · ${esc(c.offering)} · ${esc(c.occurredAt.slice(0,10))}</summary>
    <div class="detail"><p>Claim ${esc(c.evidence)} · ${book.decisions.some(d=>d.claimId===c.id)?'Credited':'No recorded credit'}</p>
    </div></details>`).join('')}`
}
