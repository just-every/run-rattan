import { ownerStyle } from './owner-style.ts'
import { style } from './style.ts'
export const esc=(value:unknown)=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
export const money=(cents:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100)
export const row=(label:string,value:unknown)=>`<div class="row"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`
export function frame(brand:string,contents:string,owner:boolean,status=200,page?:'Statements'|'Shadow close'|'Programme drafts') {
  const current=(name:string)=>page===name?' aria-current="page"':''
  const links=page?`<a href="/app"${current('Statements')}>Statements</a><a href="/app/import"${current('Shadow close')}>Shadow close</a><a href="/agents" aria-description="Agent policy and activity">Agents</a>`:
    '<a href="/app">Statements</a>'+(owner?'<a href="/app/import">Shadow close</a><a href="/agents">Agents</a>':'')
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${page??'Partner statements'} · ${esc(brand)}</title><link rel="stylesheet" href="/fonts/fonts.css"><style>${style}${page?ownerStyle:''}</style></head>
  <body><header><a class="brand" href="/app"><img width="35" height="35" src="/brand/mark.svg" alt="">${esc(brand)}</a>
  <nav>${links}</nav></header><main>${contents}</main></body></html>`,{status,headers:{
    'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Referrer-Policy':'same-origin',
    'Content-Security-Policy':"default-src 'none'; img-src 'self'; font-src 'self'; style-src 'self' 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    'X-Content-Type-Options':'nosniff'
  }})
}
