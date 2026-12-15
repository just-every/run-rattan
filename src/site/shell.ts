/// <reference types="vite/client" />
import { iconHead } from '../base/icon-head'
import { escape } from '../base/run-site'
import run from './run.json'
import './shell.css'

export const links=`<a href="/docs">Docs</a><a href="/contract">Contract</a><a href="${escape(run.repository)}">Source</a>`
export const brand=`<a class="rattan" href="/"><picture><source media="(min-resolution: 2dppx), (min-width: 1100px)" srcset="/brand/mark-header.svg"><img alt="" src="/brand/mark-32.svg"></picture>Rattan</a>`
export const header=`<header class="mast">${brand}<nav aria-label="Main">${links}<a class="r-run" href="/run">Run Rattan</a></nav></header>`
export const foot=`<footer class="colophon">${brand}<span>Open source. You can also have all the source for free.</span><nav aria-label="Footer">${links}</nav></footer>`

export function page(title:string, description:string, styles:string[], body:string, cls:string) {
  return `<!doctype html><html lang="en"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${escape(title)}</title><meta name="description" content="${escape(description)}">
    ${iconHead}<link rel="stylesheet" href="/fonts/fonts.css"><link rel="stylesheet" href="/rer-theme.css">
    ${styles.map(href=>`<link rel="stylesheet" href="${escape(href)}">`).join('')}
    </head><body class="${cls}">${body}</body></html>`
}
