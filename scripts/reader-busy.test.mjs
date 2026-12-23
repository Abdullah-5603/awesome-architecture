import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const stub=new Proxy(function(){},{
  get:(_,key)=>key===Symbol.toPrimitive?()=>0:key===Symbol.iterator?[][key].bind([]):stub,
  set:()=>true,
  apply:()=>stub
})
const source=fs.readFileSync(new URL('../.preview-v2/reader.js',import.meta.url),'utf8')
const settle=()=>new Promise(resolve=>setImmediate(resolve))

function reader({headings=[]}={}){
  const requests=[],listeners=[],buttonListeners=[],main={}
  const outline={disabled:false,removeAttribute:name=>{if(name==='disabled')outline.disabled=false}}
  const shelfButton={addEventListener:(type,fn,options)=>buttonListeners.push({type,fn,signal:options?.signal})}
  const sheet={label:'',opened:[],classList:stub,close:()=>{},
    setAttribute(name,value){if(name==='aria-label')sheet.label=value},
    showModal:()=>sheet.opened.push(sheet.label)}
  let story
  const newStory=()=>{
    const state={busy:'true',html:'',filled:false}
    return {state,node:new Proxy({
      setAttribute:(name,value)=>{if(name==='aria-busy')state.busy=value},
      replaceChildren:()=>state.filled=true,
      querySelectorAll:()=>[]
    },{
      get:(target,key)=>key in target?target[key]:stub,
      set:(_,key,value)=>{if(key==='innerHTML')state.html=value;return true}
    })}
  }
  const list=['one','two'].map(slug=>({link:'/templates/'+slug,name:slug,cat:'demo'}))
  const context=vm.createContext({
    $:selector=>({'.story':story.node,'main':main,'.shelf':{innerHTML:''},'.readTools [data-reader="outline"]':outline,
      '.readTools [data-reader="shelf"]':shelfButton})[selector]??stub,
    $$:selector=>selector==='.story h2'?headings:[],icon:()=>'',dialog:sheet,window:stub,
    localStorage:stub,sessionStorage:stub,URL,AbortController,scrollY:0,innerHeight:0,
    console:{error:()=>{}},contentDB:null,siteRoot:new URL('https://example.test/'),
    lessons:[],groups:[],subjects:[],cases:[],scenes:[],glyphs:[],templates:list,
    categories:{all:'all',demo:'demo'},catalog:{topics:[],supplements:[]},page:'',
    frame:()=>{},doc:link=>link,original:link=>'https://example.test/original'+link,sceneUrl:()=>'',
    fetch:(url,{signal})=>new Promise((resolve,reject)=>requests.push({url:String(url),signal,resolve,reject})),
    document:{title:'',body:{classList:stub},documentElement:stub,head:stub,
      addEventListener:(type,fn,options)=>listeners.push({type,fn,signal:options?.signal}),
      querySelector:()=>stub,createElement:()=>stub,getElementById:()=>null}
  })
  vm.runInContext(source,context)
  return {
    requests,outline,sheet,
    open(slug){
      const {state,node}=newStory()
      context.resetReader()
      story={node}
      assert.equal(context.openReader('templates',slug,''),true)
      // The browser reads the attribute from the markup; a disabled button gets no clicks.
      outline.disabled=/data-reader="outline" disabled/.test(main.innerHTML)
      return state
    },
    click(name){
      if(name==='outline'&&outline.disabled)return
      const el={dataset:{reader:name},closest:()=>null}
      const target={closest:selector=>selector==='[data-reader="'+name+'"]'||selector==='[data-reader],[data-jump]'?el:null}
      // The event reaches the button's own listeners first, then bubbles to the document.
      const own=name==='shelf'?buttonListeners:[]
      for(const {type,fn,signal} of [...own,...listeners])
        if(type==='click'&&!signal?.aborted)fn({target,preventDefault:()=>{},detail:1})
    }
  }
}
const article={ok:true,json:()=>({body:'',tests:[],verdict:''})}

for(const [name,fail] of [
  ['a network error',request=>request.reject(new Error('offline'))],
  ['a missing article',request=>request.resolve({ok:false})]
])test(`${name} shows the original-page link and clears the busy state`,async()=>{
  const r=reader(),story=r.open('one')
  assert.equal(story.busy,'true')
  fail(r.requests[0])
  await settle()
  assert.match(story.html,/href="https:\/\/example\.test\/original\/templates\/one"/)
  assert.equal(story.busy,'false')
})

test('a loaded article fills the story and clears the busy state',async()=>{
  const r=reader(),story=r.open('one')
  r.requests[0].resolve(article)
  await settle()
  assert.deepEqual(story,{busy:'false',html:'',filled:true})
})

for(const [name,finish] of [
  ['fails',request=>request.reject(new Error('aborted'))],
  ['succeeds',request=>request.resolve(article)]
])test(`an older aborted request that ${name} leaves the newer article alone`,async()=>{
  const r=reader()
  r.open('one')
  const newer=r.open('two')
  assert.equal(r.requests[0].signal.aborted,true)
  finish(r.requests[0])
  await settle()
  assert.deepEqual(newer,{busy:'true',html:'',filled:false})
  r.requests[1].resolve(article)
  await settle()
  assert.deepEqual(newer,{busy:'false',html:'',filled:true})
})

const heading={id:'overview',textContent:'一、Overview'}

test('the shelf opens and the outline stays disabled while the article loads',()=>{
  const r=reader()
  r.open('one')
  assert.equal(r.outline.disabled,true)
  r.click('shelf')
  r.click('outline')
  assert.deepEqual(r.sheet.opened,['同类文章'])
})

for(const [name,fail] of [
  ['a network error',request=>request.reject(new Error('offline'))],
  ['a missing article',request=>request.resolve({ok:false})]
])test(`after ${name} the shelf still opens and the outline stays disabled`,async()=>{
  const r=reader({headings:[heading]})
  r.open('one')
  fail(r.requests[0])
  await settle()
  assert.equal(r.outline.disabled,true)
  r.click('shelf')
  r.click('outline')
  assert.deepEqual(r.sheet.opened,['同类文章'])
})

test('a loaded article with headings enables the outline, and each button opens one drawer',async()=>{
  const r=reader({headings:[heading]})
  r.open('one')
  r.requests[0].resolve(article)
  await settle()
  assert.equal(r.outline.disabled,false)
  r.click('shelf')
  r.click('outline')
  assert.deepEqual(r.sheet.opened,['同类文章','本页目录'])
})

test('a loaded article without headings keeps the outline disabled',async()=>{
  const r=reader()
  r.open('one')
  r.requests[0].resolve(article)
  await settle()
  assert.equal(r.outline.disabled,true)
})

test('leaving a pending article keeps one shelf drawer per click on the new page',()=>{
  const r=reader()
  r.open('one')
  r.open('two')
  assert.equal(r.requests[0].signal.aborted,true)
  r.click('shelf')
  assert.deepEqual(r.sheet.opened,['同类文章'])
})
