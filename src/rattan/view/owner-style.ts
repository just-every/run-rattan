// Only the owner's programme planning, draft review and historical intake pages.
export const ownerStyle=`
body{background:#fff;color:#202151;font-size:17px;line-height:1.45}
main *,header *{min-width:0}
header{padding:10px max(24px,(100% - 1120px)/2);min-height:76px;gap:6px}
.brand{font-size:25px;font-weight:620;gap:8px}
.brand img{width:36px;height:36px;flex:none}
header nav{gap:12px;font-size:16px;justify-content:flex-start}
header nav a{padding:0 12px;border-radius:10px;font-weight:510}
header nav a[aria-current]{color:#29296c;background:#f0efff}
a{font-weight:550;display:inline-flex;align-items:center;min-height:44px;line-height:1.25;text-underline-offset:4px}
main{padding:32px 32px 48px}
h1,h2,h3{font-weight:580;line-height:1.16;letter-spacing:-.027em;text-wrap:balance}
h1{color:#29296c;font-size:47px;letter-spacing:-.045em}
h2{font-size:26px}h3{font-size:20px}
small,p,.crumb{color:#525575;text-wrap:pretty}
small{font-size:15px}
b,strong{font-weight:600}
.eyebrow{font-size:13px;letter-spacing:.12em;color:#44429b}
.crumb{display:flex;gap:14px;align-items:center;font-size:16px;margin-bottom:8px;flex-wrap:wrap}
.empty .crumb{margin-bottom:36px}.empty h1{margin-top:12px}.empty>p{font-size:19px;margin:8px 0 24px}
main:has(.empty){padding-top:12px}
.intake .fields{align-items:end}
.intake input{border-color:#787b99;min-height:calc(1lh + 24px)}
.intake input:focus-visible{border-color:#29296c}
.intake .note{padding-bottom:6px}
:focus-visible{outline:3px solid #6861d5;outline-offset:4px}
@media(max-width:720px){
  body{font-size:16px}
  header{min-height:63px;padding:8px 14px}
  .brand{font-size:21px;gap:5px}
  .brand img{width:30px;height:30px}
  header nav{gap:2px;font-size:14px}
  header nav a{padding:0 6px}
  main{padding:20px 18px 36px}
  h1{font-size:34px}h2{font-size:23px}h3{font-size:19px}
  small{font-size:14px}
  .crumb{font-size:15px;gap:10px;margin-bottom:5px}
}
`
