import { iconHead } from '../../base/icon-head.ts'

export const esc=(value:unknown)=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const dollars=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'})
export const money=(cents:number)=>dollars.format(cents/100)
export const row=(label:string,value:unknown)=>`<div class="row"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`
export const query=(path:string,params:Record<string,string>)=>path+'?'+esc(new URLSearchParams(params))
export const date=(value:string)=>new Date(value).toLocaleDateString('en-US',{dateStyle:'medium',timeZone:'UTC'})
export const split=(left:string,right:string)=>`<div class="split"><div class="work">${left}</div><aside>${right}</aside></div>`
export const note='This balance is separate from live obligations. No money moves.'
export const noBatches='No batches prepared. A statement alone does not show payment.'
export const toolLink=(group:string,label:string)=>`<a href="/docs/agents#${group}">${label}</a>`
const routes={
  Statements:'/app','Shadow close':'/app/import', Partners:'/app/partners', Programme:'/app/programme',
  Payouts:'/app/payouts', Reports:'/app/reports', Agents:'/agents'
}
const create=`<button type="button" popovertarget="create" class="new tip" aria-label="New">+</button>
  <nav id="create" popover aria-label="New">
    <a href="/app/import">Shadow close</a><a href="/app/import">Reconcile another sale</a>
    ${toolLink('claim','Record an introduction · Agent guide')}
    ${toolLink('invite','Invite a partner · Agent guide')}
    <a href="/docs/agents">Agent tools and partner invitations</a>
  </nav>`

export function frame(brand:string,contents:string,owner:boolean,status=200,page='Statements') {
  const links=Object.entries(routes).filter(([name])=>owner||name==='Statements').map(([name,href])=>{
    const active=name===page||name==='Programme'&&page==='Programme drafts'||name==='Agents'&&page==='Agent tools'
    return `<a href="${href}"${active?' aria-current="page"':''}>${name}</a>`
  }).join('')
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(page)} · ${esc(brand)}</title>${iconHead}<link rel="stylesheet" href="/fonts/fonts.css">
  <link rel="stylesheet" href="/workspace.css"><script src="/workspace.js" defer></script></head>
  <body><a href="#main" class="skip">Skip to content</a><header><div class="head">
  <a class="brand" href="/app"><picture><source media="(min-resolution: 1.5dppx)" srcset="/brand/mark-header.svg"><img width="42" height="40" src="/brand/mark-32.svg" alt=""></picture>${esc(brand)}</a>
  <nav class="tabs" aria-label="Main">${links}</nav>
  ${owner?'<span class="private">Private to the company</span>'+create:''}</div></header>
  <main id="main">${contents}</main></body></html>`,{status,headers:{
    'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Referrer-Policy':'same-origin',
    'Content-Security-Policy':"default-src 'none'; img-src 'self'; font-src 'self'; script-src 'self'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    'X-Content-Type-Options':'nosniff'
  }})
}
