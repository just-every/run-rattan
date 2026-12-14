// Keep native disclosure state and the document's tab order. Group all triggers
// before the readings, guide and independently expandable source documents.
export function draftStyle(count:number) {
  const closed=Array.from({length:count},(_,i)=>
    `#draft-${i}:not([open]) ~ .readings #reading-${i},#draft-${i}:not([open]) ~ .records #record-${i}{display:none}`)
  return `
${closed.join('\n')}
main{padding-top:12px}
.privacy{font-size:16px;margin:8px 0 24px}
.privacy b{color:#29296c}
details{margin:0;border:0;border-radius:0}
summary{display:flex;justify-content:space-between;align-items:center;gap:16px}
summary::-webkit-details-marker{display:none}
summary span{float:none}
.sign{font-size:24px;line-height:1;flex:none}
.sign:before{content:'+'}details[open]>summary .sign:before{content:'−'}
.draft+.draft{margin-top:14px}
.draft summary{gap:20px;padding:16px 24px;border:1px solid #dcddef;border-radius:15px}
.draft[open] summary{background:#f0efff;border-color:transparent}
.identity{flex:1;display:grid;gap:3px}
.identity b{font-size:26px;font-weight:615;letter-spacing:-.035em;line-height:1.15}
.identity small{font-size:14px;font-weight:400}
.times{display:grid;width:64%;grid-template-columns:1.2fr 1fr 1fr;gap:14px}
.times>span{display:grid;gap:3px;padding:10px 20px;align-content:space-between}
.times>span>span{font-size:15px;color:#525575;font-weight:400}
.times b{font-size:26px;letter-spacing:-.03em}
.hold{background:#e2dfff;border-radius:7px;color:#29296c}
.times .hold span{color:inherit}
.readings{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:30px;margin-top:28px}
.shared{order:-1;font-size:16px}
.readings h2{font-size:22px}
.readings p,.readings h2{margin-top:8px}
.eyebrow span{text-transform:none;font-size:15px;letter-spacing:.02em}
.calc{display:flex;justify-content:space-between;gap:0 8px;flex-wrap:wrap;border-top:1px solid #dcddef;padding:6px 0;font-size:16px}
p+.calc{margin-top:10px}
.help{display:flex;align-items:center;flex-wrap:wrap;gap:4px 28px;margin-top:20px}
.unresolved[open] ~ .help small{display:none}
.records{display:grid;grid-template-columns:1fr 1fr;gap:24px;align-items:start;margin-top:16px}
.record{border-top:1px solid #dcddef}
.record summary{border-radius:5px;min-height:56px;padding:7px 0}
.saved{font-size:16px;padding-top:17px}
.saved h3{font-size:18px;margin:20px 0 6px}
.saved p{margin-bottom:8px;white-space:pre-wrap}
.saved .row{padding:8px;gap:1px 8px}
.saved .row strong{white-space:pre-wrap;font-weight:600}
.saved .hold,.saved .hold+.row{border:0}
@media(min-width:1080px){
  .readings:has(.shared){grid-template-columns:.9fr 1.3fr}
  main:has(.draft[open] ~ .draft[open]) .readings:has(.shared){grid-template-columns:.85fr 1.14fr 1.08fr}
}
@media(max-width:880px){
  .draft summary{display:grid;grid-template-columns:1fr 22px;gap:10px;padding:14px}
  .draft .sign{grid-area:1/2}
  .times{grid-column:1/-1;width:100%}
}
@media(max-width:720px){
  main{padding-top:5px}
  .privacy{font-size:14px;margin:7px 0 18px}
  .draft+.draft{margin-top:13px}
  .identity{gap:2px;font-size:15px}
  .identity b{font-size:21px}
  .identity small{font-size:13px}
  .times{grid-template-columns:1.12fr 1fr .98fr;gap:4px}
  .times>span{padding:6px 4px;gap:4px}
  .times b{font-size:19px}
  .times>span>span{font-size:14px;line-height:1.2}
  .readings{grid-template-columns:1fr;gap:22px;margin-top:22px}
  .shared{order:1}
  .help{margin-top:12px}
  .calc{font-size:15px}
  .records{grid-template-columns:1fr;gap:14px}
  .record summary{min-height:62px}
}
`
}
