import type { Book, Context } from '../model.ts'
import { date, esc, money, query, split } from './frame.ts'
import { ledger, link, names, type Sale, type Statement } from './ledger.ts'
import { balances, card, leftNote } from './balances.ts'

export function picker(book:Book,selected=''){
  const options=[...names(book)].map(([id,name])=>`<option value="${esc(id)}"${id===selected?' selected':''}>${esc(name)}</option>`).join('')
  const all='All partners · '+book.partners.length
  return `<div class="picker">
    <nav class="tabs" aria-label="Recent partners"><a href="/app"${selected?'':' aria-current="page"'}>${all}</a></nav>
    <form action="/app"><select name="partner" aria-label="Partner"><option value="">${all}</option>${options}</select><button>View</button></form></div>`
}

function progress(s:Sale){
  const steps=['Claim considered','Payment collected','Statement prepared','Batch prepared','Settled']
  const step=s.settled?5:s.batches.length?4:s.entries.length?3:2
  const label=!s.decision?.claimId?'Needs review':!s.credited?'Not credited':steps[step-1]
  return `<span class="progress"><span aria-hidden="true">${steps.map((title,i)=>`<i data-tip="${title}" class="${i<step?'filled':''}"></i>`).join('')}</span>${step} of 5 · ${label}</span>`
}
function partnerRow({partner,mode,label,terms,totals,groups,status,count}:Statement){
  return `<div class="entry"><details><summary><span>${esc(label)} <small class="tag">${mode}</small></span>
    <span>${esc(terms?.track??'Unassigned')}</span><span>${count}<span class="phone"> credited</span></span>
    <span>${money(totals.due)}${totals.held>0?'<small>'+money(totals.held)+' on hold</small>':''}</span>
    <span class="${status==='Disputed'?'pink tag':''}">${status}</span></summary>
    <div class="sales">${groups.map(s=>`<a href="${link(partner.id,mode,s.fact.id)}">
      <span>${esc(s.fact.offering)} · ${esc(s.fact.evidence)}<small>${date(s.fact.occurredAt)}</small></span>${progress(s)}
      <b>${s.decision?.claimId||s.entries.length?money(s.due):'—'}</b><span>Open timeline ›</span></a>`).join('')||'<p>No sales in this statement.</p>'}</div>
    </details><a class="tip" aria-label="Open statement" href="${link(partner.id,mode)}">›</a></div>`
}
export function select(field:string,label:string,choices:string[],params:URLSearchParams){
  return `<label>${label}<select name="${field}">${choices.map(v=>`<option value="${v}"${params.get(field)===v?' selected':''}>${v||'All'}</option>`).join('')}</select></label>`
}
export function overview(book:Book,ctx:Context,params:URLSearchParams){
  const live=ledger(book,ctx,'live')
  const all=[live,ledger(book,ctx,'shadow'),ledger(book,ctx,'test')]
  const chosen=params.get('mode'),track=params.get('track'),status=params.get('status'),q=params.get('q')?.trim().toLowerCase()??''
  const rows=all.flatMap(l=>l.rows).filter(r=>{
    if(chosen&&r.mode!==chosen)return false
    if(!chosen&&!r.groups.length&&!r.batches.length){
      if(r.mode!=='live'||all.some(l=>l.rows.some(x=>x.partner===r.partner&&(x.groups.length||x.batches.length))))return false
    }
    return (!track||r.terms?.track===track)&&(!status||r.status===status)&&
      (!params.has('hold')||r.totals.held>0)&&[r.label,r.partner.id,...r.groups.flatMap(s=>[s.fact.offering,...s.activity.map(f=>f.evidence),...s.considered.map(c=>c.evidence)])].some(x=>x.toLowerCase().includes(q))
  }).sort((a,b)=>Number(b.status==='Disputed')-Number(a.status==='Disputed')||b.totals.due-a.totals.due||a.label.localeCompare(b.label))
  const n=Math.max(1,Math.ceil(rows.length/25)),page=Math.min(n,Math.max(1,Number.parseInt(params.get('page')??'1')||1))
  const pager=(i:number,text:string)=>`<a href="${query('/app',{...Object.fromEntries(params),page:String(i)})}"${page===i?' aria-current="page"':''}>${text}</a>`
  const filters=`<form class="filter" action="/app"><input type="search" name="q" value="${esc(q)}" aria-label="Search partners, sales or references" placeholder="Partner, sale or reference">
    <button class="secondary">Search</button><details${chosen||track||status||params.has('hold')?' open':''}><summary>Filters</summary><div class="bar">
    ${select('track','Track',['','agency','affiliate'],params)}${select('status','Statement',['','Disputed','Review','On hold','Outstanding',...live.rows.some(r=>r.totals.back)?['Old tool pays']:[],'Nothing due','Credit'],params)}
    ${select('mode','Mode',['','live','shadow','test'],params)}
    <label><input type="checkbox" name="hold" ${params.has('hold')?'checked':''}> On hold</label>
    <button>Apply filters</button></div></details>${params.size?'<a href="/app">Clear</a>':''}</form>`
  const table=`<div class="index"><div class="columns"><span>Partner</span><span>Track</span><span>Sales</span><span>Outstanding</span><span>Statement</span></div>
    ${rows.slice((page-1)*25,page*25).map(partnerRow).join('')||'<p>No matching statements.</p>'}
    <nav class="pages" aria-label="Statement pages">${rows.length} ${rows.length===1?'statement':'statements'}
    ${page>1?pager(page-1,'Previous'):''} ${pager(page,String(page))} of ${n} ${page<n?pager(page+1,'Next'):''}</nav></div>`
  const next=rows.find(r=>r.groups.length)
  return picker(book)+split(`<h1>Statements</h1><p class="lead">${book.partners.length} partners · ${live.report.totals.saleCount} credited live sales</p>`+filters+table,
    card('All partners',balances(live.report),next?`<a class="button" href="${link(next.partner.id,next.mode)}&amp;preview=1" aria-label="Preview statement for ${esc(next.label)}">Preview statement</a>`:'',
      '<p>Live balances. Shadow statements are kept apart.</p>'+leftNote(book,live.report)+(next?'<p>Selected for preview · '+esc(next.label)+' · '+next.mode+'</p>':''),'/app/reports')+'<p>A statement alone does not show payment.</p>')
}
