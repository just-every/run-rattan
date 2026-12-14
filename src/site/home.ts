/// <reference types="vite/client" />
import { iconHead } from '../base/icon-head'
import type { EditionIdentity } from '../base/identity'
import { escape, type RunData } from '../base/run-site'
import { story } from './story'
import styles from './home.css?inline'

export function homeHtml(identity: EditionIdentity, data: RunData): string {
  const product = escape(identity.product)
  const repository = escape(data.repository)
  const guide = `${repository}/blob/v0.1.2/README.md#open-a-statement`
  const references = `<a href="${guide}">Docs</a><a href="${repository}">GitHub</a>`

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${product} · Referral commissions and partner statements</title>
  <meta name="description" content="See why one referral earned credit, how a partial refund changed the commission and which earnings are still on hold.">
  ${iconHead}
  ${identity.fonts ? `<link rel="stylesheet" href="${escape(identity.fonts)}">` : ''}
  <style>${styles}</style>
</head>
<body>
<div class="page">
  <header>
    <a class="brand" href="/"><img src="${escape(identity.mark)}" width="68" height="68" alt="">${product}</a>
    <nav aria-label="Main navigation">${references}<a class="run" href="/run">Run ${product}</a></nav>
  </header>
  ${story}
  <footer>
    <nav aria-label="Footer navigation">${references}</nav>
  </footer>
</div>
</body>
</html>`
}
