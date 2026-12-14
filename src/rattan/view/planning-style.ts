export const planningStyle=`
main{padding-top:62px}
.planning{display:grid;grid-template-columns:40% 1fr;gap:56px;padding:36px 0}
h1{font-size:56px}
.planning h2{font-size:31px}
.count{margin-bottom:22px;color:#29296c;background:#f0efff;padding:10px 16px;border-radius:10px;display:inline-block}
.request{font-size:24px;color:#202151;line-height:1.4}
.request+p{margin-top:14px;font-size:18px}
.answers{margin-top:22px;border-bottom:1px solid #dcddef}
.answers>div{border-top:1px solid #dcddef;padding:14px 0;display:grid;grid-template-columns:25% 1fr;align-items:baseline;gap:8px}
.answers b{font-size:20px}
.actions{display:flex;align-items:center;flex-wrap:wrap;gap:12px 24px;margin-top:26px}
.primary,aside a{border-radius:30px;text-decoration:none;min-height:50px;padding:11px 26px;justify-content:center}
.primary{background:#29296c;color:white;font-size:18px}
.planning small{display:block;margin-top:17px}
aside{border-radius:16px;background:#f0efff;padding:32px 40px;margin-top:44px;display:flex;gap:54px;align-items:center;justify-content:space-between}
aside div{max-width:745px}
aside p{margin-top:8px}
aside a{color:#29296c;border:1px solid #29296c;flex:none}
@media(max-width:880px){
  main{padding-top:28px}
  .planning{display:block;padding:0}
  .title{padding:16px;background:#f0efff;border-radius:14px;margin-bottom:22px}
  .count{font-size:15px;padding:0;margin-bottom:5px}
  h1{font-size:36px}
  .planning h2{font-size:24px}
  .request{font-size:19px}
  .request+p{font-size:16px}
  .answers{margin-top:15px}
  .answers>div{padding:10px 0;font-size:14px;gap:4px}
  .answers b{font-size:16px}
  .actions{gap:8px 14px;margin-top:20px;font-size:15px}
  .primary{padding:10px 14px;min-height:46px;font-size:16px}
  aside{display:block;background:white;margin-top:24px;border-top:1px solid #dcddef;border-radius:0;padding:22px 0}
  aside h2{font-size:22px}
  aside p{font-size:15px}
  aside a{margin-top:14px;min-height:44px;font-size:16px}
}
`
