import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {installation} from './installation.mjs'

export async function companyStore(t,rosterInstallation,actions,builtStore){
  const dir=mkdtempSync(join(tmpdir(),'rattan-policy-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const worker=process.env.RATTAN_BUILT_WORKER==='1'?builtStore??(await import('./worker.mjs')).workerStore:undefined
  const state=await installation(t,join(dir,'store'),worker && ((...args)=>worker(...args,actions)),rosterInstallation)
  if(!worker && actions)state.env.RATTAN_ACTIONS={fetch:actions}
  return state
}

// Fixed identities at the synthetic issuer. The computer's sponsor starts as
// an ordinary member. Neither the tool arguments nor the scope request can
// pick a different sponsor or promote one.
const sponsor={id:'person-407',email:'ops@example.test',name:'Operations',invite:0}
const outside={id:'person-811',email:'stella@example.test',name:'Stella',invite:0}
const act={sub:'computer-23',name:'Programme computer',specialist:'partnerships'}
const team=(role='member',other='member')=>[{...sponsor,role},{...outside,role:other}]

async function confirm(s,person,agent,consent){
  // MAIL_PROVIDER=none. The owner can reissue a pending native invitation
  // and the synthetic recipient consumes its single-use link locally.
  const response=await s.account('invite',{email:person.email,displayName:person.name},{cookie:s.cookie})
  assert.equal(response.status,202)
  const {delivery,inviteUrl}=await response.json()
  assert.equal(delivery,'failed')
  const joined=await s.account('confirm',{token:new URL(inviteUrl).searchParams.get('token')})
  assert.equal(joined.status,303)
  const cookie=joined.headers.get('set-cookie').split(';')[0]
  const {operator}=await (await s.account('session',undefined,{cookie})).json()
  assert.equal(operator.email,person.email)
  assert.equal(operator.role,'member')
  assert.notEqual(operator.id,person.id)
  return {cookie,operator,token:{sub:person.id,email:person.email,act:agent,consent}}
}

export async function computers(s,pairs){
  // Business commits the pending accounts before reporting unavailable mail.
  const initial=await s.settingsRequest(team())
  assert.equal(initial.status,503)
  assert.equal((await initial.json()).error,'invitation_delivery_failed')
  const states=async members=>(await s.roster(members)).map(m=>m.state)
  assert.deepEqual(await states(team()),['invited','invited'])
  const ops=await confirm(s,sponsor,act,'computer-consent')
  const partner=await confirm(s,outside,{sub:'partner-agent',name:'Partner',specialist:'partnerships'},'partner-consent')
  const roster=(role='admin',other='member')=>s.roster(team(role,other))
  const withoutId=()=>s.roster(team('admin').map(({id,...member})=>id===sponsor.id?member:{id,...member}))
  const remove=()=>s.roster([{...outside,role:'member'}])
  assert.deepEqual(await states(team()),['active','active'])
  const authorize=async(name,exp)=>{
    const tool='rattan.'+name
    const rpc=await s.authorize({...ops.token,scope:pairs[tool].join(' '),...(exp?{exp}:{})})
    return (args,requestState)=>rpc('tools/call',{name:tool,arguments:args,requestState})
  }
  const call=async(name,args,requestState)=>(await authorize(name))(args,requestState)
  return {ops,partner,roster,withoutId,remove,call,authorize}
}
