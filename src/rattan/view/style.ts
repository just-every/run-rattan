export const style=`
*{box-sizing:border-box}body{margin:0;color:#1d2145;background:#fafaff;font:16px/1.5 Outfit,system-ui,sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
header,nav,.row,.bar{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
header{background:white;border-bottom:1px solid #dedff0;padding:16px max(5%,(100vw - 1120px)/2)}
.brand{display:flex;align-items:center;gap:9px;font-size:24px;letter-spacing:-.7px;color:#29296c;text-decoration:none;font-weight:600}
main{max-width:1184px;margin:auto;padding:40px 32px 76px}
a{color:#44429b;text-underline-offset:3px}
nav a{text-decoration:none;font-weight:500}a:hover{text-decoration:underline}
h1,h2,h3,p{margin:0}h1{font-weight:500;letter-spacing:-.045em;line-height:1.1;font-size:clamp(36px,4vw,56px)}
h2{font-size:23px;font-weight:550;letter-spacing:-.5px}h3{font-size:17px;font-weight:550}
p,small{color:#535774}small{font-size:14px}.eyebrow{font-size:12px;letter-spacing:.14em;text-transform:uppercase;font-weight:650;color:#484795}
.hero{padding:36px;border-radius:22px;background:radial-gradient(ellipse at 62% 110%,#fff2e1 0,transparent 54%),linear-gradient(132deg,#e7e7ff,#dcdbff 60%,#c8c5f7);display:grid;grid-template-columns:minmax(0,1.35fr) minmax(300px,1fr);align-items:center;gap:32px;margin:22px 0 36px}
.hero h1{margin:14px 0}.amount{font-size:clamp(38px,4vw,56px);line-height:1.16;letter-spacing:-.045em;font-weight:500;color:#29296c;margin:6px 0 16px}
.panel,details,fieldset{min-width:0;background:white;border:1px solid #dedff0;border-radius:16px;padding:24px;margin:0}
.panel{box-shadow:0 8px 24px #29296c0a}.row{padding:10px 0;border-top:1px solid #e6e7f3;align-items:baseline;gap:6px}
.row strong{font-weight:550}.bar{margin:18px 0}
details{margin:12px 0;padding:0}summary{cursor:pointer;padding:20px 22px;font-weight:550;color:#29296c}
summary span{float:right}.detail{padding:0 22px 16px}.detail p{margin-bottom:12px}
button,.button{display:inline-block;background:#29296c;color:white;text-decoration:none;border:0;font:inherit;font-weight:500;cursor:pointer;border-radius:10px;padding:11px 18px}
select,input,textarea{font:inherit;color:#1d2145;border:1px solid #bcbdd6;background:white;border-radius:9px;padding:10px 12px;max-width:100%;min-width:0}
select{max-width:220px}input,textarea{display:block;width:100%;margin-top:5px}
.statement-picker{max-width:100%;justify-content:flex-start}
.statement-picker select[name=partner]{max-width:min(100%,32rem)}
@media(max-width:720px){.statement-picker{gap:8px}.statement-picker select{padding-inline:8px}}
label{display:block;font-weight:500;font-size:15px}label small{display:block;font-weight:400}
fieldset{margin:20px 0;padding:16px 24px 24px}legend{font-size:20px;font-weight:550}
.fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.narrow{max-width:820px;margin:auto}.narrow>p{margin:12px 0 24px}
.note{padding:14px 18px;background:#efefff;border-radius:10px;margin:16px 0}
footer{margin:24px 0;color:#535774;font-size:14px}
:focus-visible{outline:3px solid #7774da;outline-offset:3px}
@media(max-width:720px){header{padding:12px 18px}.brand{font-size:21px}nav{font-size:14px}main{padding:20px 16px 56px}.hero,.fields{grid-template-columns:1fr}.hero{padding:22px 16px 16px;gap:18px;margin:16px 0 26px}fieldset,.panel{padding:16px}summary{padding:16px}.detail{padding:0 16px 16px}.bar{gap:10px}.row{font-size:15px}select{max-width:100%}h2{font-size:21px}}
@media print{header,nav,button,.button,form{display:none}.hero{background:white;padding:0}details{break-inside:avoid}main{padding:0}}
`
