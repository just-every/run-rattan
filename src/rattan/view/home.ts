import { programmeDrafts } from '../programme/drafts.ts'
import { memberHome } from './kit.ts'
import type { Book, Context, Fact } from '../model.ts'
import { statement } from './statement.ts'
import { esc } from './frame.ts'

export function home(book:Book,ctx:Context,url:URL,revision:number|string) {
  const owner=ctx.role==='owner'
  if(!owner)return memberHome(book,ctx,String(revision))
  const count=programmeDrafts(book).length
  const drafts=`<div class="bar"><a href="/app/drafts">Programme drafts (${count})</a><small>Private to owners</small></div>`
  const partners=book.partners
  if(!partners.length)return drafts+`<section class="hero"><div><div class="eyebrow">Partner programmes</div>
    <h1>Show every partner how they earned it.</h1>
    <p>Follow a sale from the first introduction to the last adjustment.</p></div>
    <div class="panel"><h2>Your first statement</h2><p>Bring an introduction, competing checkout code, collection and refund. Compare credit without moving money.</p><br>
    <a class="button" href="/app/import">Start a shadow close</a><p><a href="/docs/agents">Agent tools and partner invitations</a></p></div></section>`
  const selected=url.searchParams.get('partner')??partners[0].id
  const partner=partners.find(p=>p.id===selected)
  if(!partner)throw Error('Unknown membership')
  const mode=(url.searchParams.get('mode')??book.lines.find(l=>l.partnerId===partner.id)?.mode??'shadow') as Fact['mode']
  if(!['shadow','test','live'].includes(mode))throw Error('Unknown mode')
  const options=(items:string[],active:string)=>items.map(v=>`<option${v===active?' selected':''}>${esc(v)}</option>`).join('')
  const choose=`<form class="bar" method="get" action="/app"><nav><select aria-label="Partner" name="partner">${partners.map(p=>`<option value="${esc(p.id)}"${selected===p.id?' selected':''}>${esc(p.name)}</option>`).join('')}</select>
    <select aria-label="Mode" name="mode">${options(['shadow','test','live'],mode)}</select><button>View</button></nav>
    ${owner?'<a href="/app/import">Reconcile another sale</a>':''}</form>`
  const claims=book.claims.filter(c=>c.partnerId===partner.id)
  return drafts+choose+statement(book,partner,mode,ctx,Number(revision))+
    `<div class="bar"><h2>Referral history</h2></div>${claims.map(c=>`<details><summary>${esc(c.kind)} · ${esc(c.offering)} · ${esc(c.occurredAt.slice(0,10))}</summary>
    <div class="detail"><p>Claim ${esc(c.evidence)} · ${book.decisions.some(d=>d.claimId===c.id)?'Credited':'No recorded credit'}</p>
    </div></details>`).join('')}`
}
