import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {checkProject,validateManifest,validateDocument,buildPageDefinitions} from '../packages/next-storefront/theme-validation.mjs';

const manifest={id:'studio',version:'1.0.0',label:'فروشگاه',contract_version:1,inherits:'commerce:v1',sections:[{type:'copy',label:'متن',fields:[{key:'title',label:'عنوان',type:'text',required:true}]}]};
const document=()=>({version:1,theme:'studio',theme_version:'1.0.0',seo:{title:'',description:''},sections:[{id:'copy',type:'copy',settings:{title:'متن'}}]});

test('local pages reject invalid content and theme identity before packaging',()=>{
 const cases=[
  d=>{d.theme_version='2.0.0'},
  d=>{d.sections[0].id=undefined},
  d=>{d.sections[0].settings.title=''},
  d=>{d.sections[0].settings.title='{{product.name}}'},
  d=>{d.sections.push(structuredClone(d.sections[0]))},
  d=>{d.sections[0].settings.unknown='value'},
  d=>{d.sections[0].hidden='true'},
  d=>{d.sections[0].blocks=[{id:'one',title:'',text:''}]},
 ];
 for(const edit of cases){const d=document();edit(d);assert.throws(()=>validateDocument(d,'home',manifest))}
 assert.equal(validateDocument(document(),'home',manifest).theme,'studio');
 assert.throws(()=>validateDocument(document(),'product',manifest),/purchase/);
});
test('manifest rejects reserved inherited sections, invalid ranges and missing identities',()=>{
 for(const edit of [
  m=>{delete m.id},
  m=>{m.inherits='unsupported'},
  m=>{m.sections[0].type='hero'},
  m=>{m.sections[0].fields[0].type='select'},
  m=>{m.sections[0].fields[0].min=10;m.sections[0].fields[0].max=1},
 ]){const m=structuredClone(manifest);edit(m);assert.throws(()=>validateManifest(m))}
 assert.equal(validateManifest(manifest).id,'studio');
});
test('purchase sections, safe URLs, bounds and bindings follow the content contract',()=>{
 const d=document();d.sections=[{id:'buy',type:'product-main',settings:{}},{id:'hero',type:'hero',settings:{image:'{{product.image}}'}}];
 assert.doesNotThrow(()=>validateDocument(d,'product',manifest));
 d.sections[1].settings.href='//evil.test';assert.throws(()=>validateDocument(d,'product',manifest),/URL/);
 delete d.sections[1].settings.href;d.sections[0].hidden=true;assert.throws(()=>validateDocument(d,'product',manifest),/purchase/);
 d.sections=[{id:'grid',type:'product-grid',settings:{limit:'25'}}];assert.throws(()=>validateDocument(d,'home',manifest),/number/);
});
test('check and pack reject unimplemented routes before invoking Docker',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'commerce-theme-check-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.mkdirSync(path.join(root,'theme'));fs.mkdirSync(path.join(root,'app/(shop)/cart'),{recursive:true});
 fs.writeFileSync(path.join(root,'app/(shop)/cart/page.tsx'),'export default function Page(){}');
 fs.writeFileSync(path.join(root,'theme/manifest.json'),JSON.stringify(manifest));
 fs.writeFileSync(path.join(root,'theme/pages.json'),JSON.stringify({home:document()}));
 fs.writeFileSync(path.join(root,'theme/capabilities.json'),JSON.stringify({cart:'/cart'}));
 assert.deepEqual(checkProject(root).capabilities,{cart:'/cart'});
 const cli=path.resolve('packages/next-storefront/theme-cli.mjs');
 const missingPreview=spawnSync(process.execPath,[cli,'pack','--root',root,'--build','--image','registry.example.com/org/theme:1.0.0'],{encoding:'utf8'});
 assert.ifError(missingPreview.error);assert.notEqual(missingPreview.status,0);assert.match(missingPreview.stderr,/preview.webp/);

 const checked=spawnSync(process.execPath,[cli,'check','--root',root],{encoding:'utf8'});assert.ifError(checked.error);assert.equal(checked.status,0,checked.stderr);
 fs.writeFileSync(path.join(root,'theme/capabilities.json'),JSON.stringify({checkout:'/checkout'}));
 for(const command of ['check','pack']){
  const result=spawnSync(process.execPath,[cli,command,'--root',root,'--build'],{encoding:'utf8'});
  assert.ifError(result.error);assert.notEqual(result.status,0);assert.match(result.stderr,/Page \/checkout is not implemented/);
 }
});
test('connection check requires no admin credentials and makes only public GET requests',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'commerce-connection-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const dir of ['theme','scripts','node_modules/@commerce'])fs.mkdirSync(path.join(root,dir),{recursive:true});
 fs.symlinkSync(path.resolve('packages/next-storefront'),path.join(root,'node_modules/@commerce/next-storefront'),'dir');
 fs.copyFileSync('scripts/check-connection.mjs',path.join(root,'scripts/check-connection.mjs'));
 fs.writeFileSync(path.join(root,'theme/manifest.json'),JSON.stringify({...manifest,inherits:undefined}));
 const preload=path.join(root,'mock-fetch.mjs');
 fs.writeFileSync(preload,`
  globalThis.fetch=async(url,options)=>{
   if(options?.method&&options.method!=='GET')throw Error('Unexpected write');
   const pathname=new URL(url).pathname;
   if(pathname.includes('/admin/')||pathname.includes('/auth/'))throw Error('Unexpected private API');
   const manifest=JSON.parse((await import('node:fs')).readFileSync(new URL('./theme/manifest.json',import.meta.url),'utf8'));
   if(process.env.INVALID_RUNTIME==='1')manifest.label='different';
   return {ok:true,json:async()=>pathname.endsWith('/manifest')?{manifest,sections:['copy'],themes:['studio'],versions:{studio:'1.0.0'}}:pathname.endsWith('/store-profile')?{data:{name:'فروشگاه'}}:{data:[]}};
  };
 `);
 const env={...process.env,INTERNAL_API_URL:'http://api.test/api/v1',PUBLIC_URL:'http://shop.test'};
 for(const key of ['NODE_TEST_CONTEXT','COMMERCE_ADMIN_TOKEN','COMMERCE_ADMIN_USERNAME','COMMERCE_ADMIN_PASSWORD','STOREFRONT_VERIFY_URL'])delete env[key];
 const args=['--import',preload,path.join(root,'scripts/check-connection.mjs')];
 const success=spawnSync(process.execPath,args,{env,encoding:'utf8'});
 assert.ifError(success.error);assert.equal(success.status,0,success.stderr);assert.match(success.stdout,/read-only/);
 const mismatch=spawnSync(process.execPath,args,{env:{...env,INVALID_RUNTIME:'1'},encoding:'utf8'});
 assert.ifError(mismatch.error);assert.notEqual(mismatch.status,0);assert.match(mismatch.stderr,/does not match/);
});


test('page delivery includes named pages and validates migration destinations',()=>{
 const defs=buildPageDefinitions(manifest,{home:document(),page:document()},{about:document()},{home:{section_map:{copy:'copy'}}});
 assert.deepEqual(defs.map(p=>[p.kind,p.key]),[['home','default'],['page','about']]);
 assert.throws(()=>buildPageDefinitions(manifest,{home:document()},{},{home:{field_map:[{from_section:'copy',from_field:'title',to_section:'missing',to_field:'title'}]}}),/mapping/);
 assert.throws(()=>buildPageDefinitions(manifest,{home:document()},{},{home:{kind:'category'}}),/Only/);
});

test('dynamic choices match the target page and field',()=>{
 const d=document();
 const settings={title:'{{product.priceToman}}',image:'{{product.image}}',text:'{{store.name}}'};
 d.sections=[{id:'buy',type:'product-main',settings:{}},{id:'hero',type:'hero',settings}];
 assert.doesNotThrow(()=>validateDocument(d,'product',manifest));
 for(const [key,value] of [['image','product.priceToman'],['title','product.image'],['title','category.name'],['href','store.name']]){
  const other=structuredClone(d);
  other.sections[1].settings[key]='{{'+value+'}}';
  assert.throws(()=>validateDocument(other,'product',manifest),/binding/);
 }
 d.sections.shift();
 assert.throws(()=>validateDocument(d,'home',manifest),/binding/);
 Object.assign(settings,{image:'{{store.logo_url}}',title:'{{category.description}}'});
 assert.doesNotThrow(()=>validateDocument(d,'category',manifest));
});
