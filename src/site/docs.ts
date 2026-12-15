/// <reference types="vite/client" />
import { Marked } from 'marked'
import { escape } from '../base/run-site'
import site from '../../docs/site.json'
import run from './run.json'
import { header, page, foot } from './shell'
import './docs.css'

const files=import.meta.glob<string>('../../docs/*.md',{eager:true,query:'?raw',import:'default'})
const url=(slug:string)=>slug?'/docs/'+slug:'/docs'
const entries=site.sections.flatMap(s=>s.pages)
const demo=`<div class="calculator">
  <label for="refund">Refund · <output id="amount">$25.00</output></label>
  <input type="range" id="refund" min="0" max="100" value="25">
  <p>Gross commission <strong>$20.00</strong></p>
  <p>Adjustments <strong id="adjustment">−$5.00</strong></p>
  <p>Outstanding balance <output id="balance">$15.00</output></p>
</div>`

function article(source:string){
  const md=files['../../docs/'+source]
  if(!md)throw Error('Missing source '+source)
  const ids=new Set<string>()
  const marked=new Marked({renderer:{
    html:({text})=>escape(text),
    heading({depth,text}){
      const id=text.toLowerCase().replace(/[^a-z0-9 ]/g,'').trim().replace(/ +/g,'-')
      if(!id||ids.has(id))throw Error('Duplicate or empty heading in '+source)
      ids.add(id)
      const heading=depth===1?escape(text):`<a href="#${id}">${escape(text)}</a>`
      return `<h${depth} id="${id}">${heading}</h${depth}>`
    },
    link(token){
      const [file,anchor]=token.href.split('#')
      const entry=entries.find(e=>e.source===file)
      const href=entry?url(entry.slug)+(anchor?'#'+anchor:''):token.href.replace(/^\.\.\//,run.repository+'/blob/main/')
      return `<a href="${escape(href)}">${this.parser.parseInline(token.tokens)}</a>`
    }
  }})
  const html=marked.parse(md,{async:false}).replace('<h2 id="preview-and-access">',demo+'<h2 id="preview-and-access">')
  return {html,search:escape(md.toLowerCase().replace(/\s+/g,' '))}
}
export function guides(styles:string[]){
  const pages=entries.map(e=>({...e,...article(e.source)}))
  return pages.map((current,i)=>{
    const nav=site.sections.map(section=>`<section><h2>${section.title}</h2>`+section.pages.map(e=>{
      const a=pages.find(p=>p.slug===e.slug)!
      return `<a href="${url(e.slug)}" data-search="${a.search}"${a===current?' aria-current="page"':''}>${escape(e.label)}</a>`
    }).join('')+'</section>').join('')
    const turn=(n:number)=>{
      const a=pages[i+n]
      return a?`<a href="${url(a.slug)}">${n<0?'← ':''}${escape(a.label)}${n>0?' →':''}</a>`:''
    }
    const body=`<a class="jump" href="#guide">Skip to guide</a>${header}
      <main><aside class="book"><label for="find">Search docs</label><input type="search" id="find" placeholder="Find a guide"><output></output>
      <nav aria-label="Guides">${nav}<a href="/docs/hosting">Hosting</a></nav></aside>
      <article id="guide" tabindex="-1">${current.html}<nav aria-label="Read next">${turn(-1)}${turn(1)}</nav></article>
      </main>${foot}<script src="/guides.js" defer></script>`
    return {path:url(current.slug),html:page(current.label+' · Rattan docs','Partner statements, commission evidence and programme operations.',styles,body,'guides')}
  })
}
