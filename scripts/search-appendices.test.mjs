import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read=path=>fs.readFileSync(new URL(path,import.meta.url),'utf8')
const app=read('../.preview-v2/app.js')
const reader=read('../.preview-v2/reader.js')
const preview=read('../.preview-v2/preview.mjs')
const catalogSrc=read('../.vitepress/data/catalog.ts')

// The real matcher and link builder, so the test follows the site's search and routes.
const match=new Function(`${app.match(/^function match\(row,q\)\{[\s\S]*?\n\}/m)[0]}\nreturn match`)()
const readerLink=new Function(`${reader.match(/^function readerLink\([\s\S]*?\n\}/m)[0]}\nreturn readerLink`)()

// Every Chinese tutorial sidebar entry in catalog.ts, as { text, link }.
const sidebar=name=>{
  const block=catalogSrc.match(new RegExp(`export const ${name} = \\[([\\s\\S]*?)\\n\\]`))?.[1]
  assert.ok(block,`${name} missing from catalog.ts`)
  return [...block.matchAll(/\{ text: '([^']*)', link: '([^']*)' \}/g)].map(([,text,link])=>({text,link}))
}
const zhTutorial=sidebar('zhTutorial')
const tutorialRows=['zhTutorial','zhTutorialAdvanced','zhTutorialPractice','zhTutorialCollab','zhTutorialStack','zhTutorialOrg','zhTutorialTraining'].flatMap(sidebar)
// The same filter as .preview-v2/preview.mjs.
const filter=preview.match(/catalog\.appendices=data\.zhTutorial\.filter\((.*)\)\n/)?.[1]
assert.ok(filter,'catalog.appendices missing from preview.mjs')
const appendices=zhTutorial.filter(new Function(`return ${filter}`)())

test('derives both reference appendices from the catalog',()=>{
  assert.deepEqual(appendices.map(a=>a.link),['/tutorial/术语表','/tutorial/演进触发信号'])
})

test('global search offers the appendices for a query, not by default',()=>{
  const line=app.match(/const pool=q\?(.*)\n/)?.[1]
  assert.ok(line,'search pool missing from app.js')
  const [query,suggested]=line.split(']:[')
  assert.match(query,/catalog\.appendices/)
  assert.doesNotMatch(suggested,/appendices/)
})

test('each appendix query finds its appendix exactly once',()=>{
  const pool=[...tutorialRows,...appendices]
  for(const [q,link] of [['术语表','/tutorial/术语表'],['触发信号','/tutorial/演进触发信号']]){
    const hits=pool.filter(row=>match(row,q)&&row.link===link)
    assert.ok(hits.length>=1,`"${q}" should find ${link}`)
    // The sidebar keeps the appendix too: search shows the appendices' own rows, once.
    assert.equal(appendices.filter(row=>match(row,q)).length,1,`"${q}" should match one appendix`)
  }
})

test('appendices open their original page instead of an empty reader route',()=>{
  for(const {link} of appendices)assert.equal(readerLink(link),'')
  assert.equal(readerLink('/tutorial/01-为什么先有架构思维'),'#read/tutorial/01')
  assert.equal(readerLink('/tutorial/T01-架构图训练营'),'#read/tutorial/T01')
  // Other routes stay as they were.
  assert.equal(readerLink('/templates/payment-system/README'),'#read/templates/payment-system')
  assert.equal(readerLink('/cases/01-x'),'#read/cases/01-x')
  assert.equal(readerLink('/tutorial/README'),'')
  assert.equal(readerLink('/en/tutorial/x'),'')
})
