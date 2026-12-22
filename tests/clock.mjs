// Run the installation on a chosen date, for journeys that cross days and a month end.
// Only the clock changes. Each request to the built Worker carries the test's clock and the Worker follows it.
// SQLite also compares expiry with the machine's own clock, so choose a date ahead of it.
import {cpSync,readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {workerStore} from './worker.mjs'

const real=Date
let offset=0
export function setClock(t,instant){
  const next=real.parse(instant)-real.now()
  if(!(next>0))throw Error('Choose a date ahead of this machine')
  if(globalThis.Date===real){
    globalThis.Date=class extends real{
      constructor(...args){if(args.length)super(...args);else super(real.now()+offset)}
      static now(){return real.now()+offset}
    }
    t.after(()=>{globalThis.Date=real})
  }
  offset=next
}

const clock=`const real=Date;let offset=0;globalThis.Date=class extends real{
constructor(...args){if(args.length)super(...args);else super(real.now()+offset)}static now(){return real.now()+offset}};
`
export async function datedStore(t,filename,bindings){
  const store=await workerStore(t,filename,bindings)
  let copies=0
  // Another build can take over the same store, as an upgrade or its undo does.
  const open=async(build=resolve('dist/server'))=>{
    const root=filename+'-worker'+copies++
    cpSync(build,root,{recursive:true})
    const main=join(root,JSON.parse(readFileSync(join(root,'wrangler.json'),'utf8')).main)
    const source=readFileSync(main,'utf8'), exported=/export \{ (\w+) as default \};?\s*$/
    if(!exported.test(source))throw Error('The built Worker has no default export to date')
    writeFileSync(main,clock+source.replace(exported,(_,name)=>`export default {fetch(request,env,context){
offset=Number(request.headers.get('x-test-clock'));return ${name}.fetch(request,env,context)}};`))
    await store.reopen(root)
  }
  await open()
  return {
    reopen:open,
    get db(){return store.db},
    get outboundRequests(){return store.outboundRequests},
    dispatch(request){
      const dated=new Request(request)
      dated.headers.set('x-test-clock',String(offset))
      return store.dispatch(dated)
    },
  }
}
