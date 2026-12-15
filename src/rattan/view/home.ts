import { planning } from './planning.ts'
import { programmeDrafts } from '../programme/drafts.ts'
import { memberHome } from './kit.ts'
import type { Book, Context } from '../model.ts'
import { preview, statement } from './statement.ts'
import { ledger, modes, type Mode } from './ledger.ts'
import { overview, picker } from './index-view.ts'

export function home(book:Book,ctx:Context,url:URL,revision:number|string) {
  if(ctx.role!=='owner')return memberHome(book,ctx,String(revision))
  if(!book.partners.length)return planning(programmeDrafts(book).length)
  const params=url.searchParams,selected=params.get('partner')
  if(!selected)return overview(book,ctx,params)
  const mode=(params.get('mode')??book.lines.find(l=>l.partnerId===selected)?.mode??
    (book.extra.shadow?.some(s=>book.decisions.find(d=>d.saleId===s.saleId)?.considered.some(id=>
      book.claims.some(c=>c.id===id&&c.partnerId===selected)))?'shadow':'live')) as Mode
  if(!modes.includes(mode))throw Error('Unknown mode')
  const r=ledger(book,ctx,mode).rows.find(item=>item.partner.id===selected)
  if(!r)throw Error('Unknown membership')
  if(params.has('preview'))return preview(book,r,ctx.now,Number(revision))
  const repeat=params.get('unchanged')===String(revision)?`<p role="status">No change · Revision ${revision}</p>`:''
  return picker(book,selected)+repeat+statement(book,r,ctx.now,Number(revision),params)
}
