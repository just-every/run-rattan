export const example={
  programme:'Consulting partners',offering:'Studio annual',terms:'US referral agreement v3',accepted:'2026-02-01',
  rate:'20',window:'90',customer:'account-841',agency:'Sage & Finch',intro:'CRM-672',introduced:'2026-03-02',
  affiliate:'Stella Media',code:'STELLA-10',sale:'payment-408',sold:'2026-03-12',amount:'100.00',
  refund:'refund-034',returned:'2026-03-15',offset:'25.00'
}
export const origin='https://rattan.test'
export const post=(path,cookie,data)=>{
  const body=new URLSearchParams(data).toString()
  return new Request(origin+path,{method:'POST',body,headers:{cookie,origin,
    'content-length':String(body.length),'content-type':'application/x-www-form-urlencoded'}})
}
