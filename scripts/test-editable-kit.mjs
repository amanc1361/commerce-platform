// Run from the platform root with a freshly generated kit and its dependencies installed.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {createRequire} from "node:module";
const kit=path.resolve(process.argv[2]);
const require=createRequire(path.join(kit,"package.json"));
const ts=require("typescript");
const {renderToStaticMarkup}=require("react-dom/server");
const root=fs.mkdtempSync(path.join(kit,".convert-test-"));
try{
 for(const dir of ["theme","scripts","app"])fs.cpSync(path.join(kit,dir),path.join(root,dir),{recursive:true});
 const snapshot=()=>["imported.ts","manifest.json","pages.json"].map(file=>fs.readFileSync(path.join(root,"theme",file),"utf8"));
 function convert(input,apply=false,id="test-banner"){
  fs.writeFileSync(path.join(root,"banner.jsx"),input);
  const result=spawnSync(process.execPath,["scripts/convert.mjs","banner.jsx",id,"بنر فروشگاه","home",...apply?["--apply"]:[]],{cwd:root,encoding:"utf8"});
  if(result.error)throw result.error;return result;
 }
 const input='<div className="offer"><h2>عنوان</h2><a href="/shop"><img src="/assets/a.jpg" alt="عکس"/>خرید</a></div>';
 const before=snapshot();
 const preview=convert(input);
 assert.equal(preview.status,0,preview.stderr);
 assert.match(preview.stdout,/image3/);
 assert.deepEqual(snapshot(),before);
 for(const bad of ['<p>{product.name}</p>','<img src="javascript:alert(1)"/>','<a href="/shop" onClick="buy">پیوند</a>']){
  assert.notEqual(convert(bad,true).status,0);
  assert.deepEqual(snapshot(),before);
 }
 const result=convert(input,true);
 assert.equal(result.status,0,result.stderr);
 const after=snapshot();
 assert.notEqual(convert(input,true).status,0);
 assert.deepEqual(snapshot(),after);
 const sections=JSON.parse(after[2]).home.sections;
 const section=sections.pop();
 assert.deepEqual(sections,JSON.parse(before[2]).home.sections);
 // Render only the generated fixture with the packaged React components.
 function compile(file,imports){
  const js=ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const out={};
  new Function("exports","require",js)(out,key=>imports[key]||require(key));
  return out;
 }
 const contract=compile(require.resolve("@commerce/storefront-contract"),{});
 const sdk=compile(require.resolve("@commerce/next-storefront/editable"),{"@commerce/storefront-contract":contract});
 const view=compile(path.join(root,"theme/imported-test-banner.tsx"),{"@commerce/next-storefront/editable":sdk}).Imported_test_banner;
 const render=()=>renderToStaticMarkup(view({section,context:{store:{name:"فروشگاه"}}}));
 assert.match(render(),/data-commerce-field="image3"/);
 assert.match(render(),/src="\/assets\/a.jpg"/);
 Object.assign(section.settings,{image3:"/media/new.jpg",text1:"{{store.name}}",url2:"/new"});
 const html=render();
 assert.match(html,/src="\/media\/new.jpg"/);
 assert.match(html,/فروشگاه/);
 assert.match(html,/href="\/new"/);
 assert.doesNotMatch(html,/assets\/a.jpg/);
 const model={store:{name:"نام فروشگاه",logo_url:"/logo.svg"},product:{name:"نمونه",image:"/product.png",price:{amount:1250000,currency:"IRR"}}};
 const bound={...section,settings:{...section.settings,text1:"{{product.priceToman}}",image3:"{{product.image}}",text4:"{{product.name}}"}};
 const dynamic=()=>renderToStaticMarkup(view({section:bound,context:model}));
 assert.match(dynamic(),/۱۲۵٬۰۰۰ تومان/);
 assert.match(dynamic(),/src="\/product.png"/);
 assert.match(dynamic(),/alt="نمونه"/);
 model.product.price.amount=102;
 assert.match(dynamic(),/۱۰٫۲ تومان/);
 model.product.price=null;
 assert.match(dynamic(),/استعلام قیمت/);
 bound.settings.image3="{{store.logo_url}}";
 assert.match(dynamic(),/src="\/logo.svg"/);
 console.log("PASS conversion, validation, no overwrite, dynamic bindings and SSR");
 const complex=`import React from "react";
 const href="/shop";
 const Banner=()=>{
   const title="بهار";
   return <><section style={{backgroundImage:'url("/back.jpg")',backgroundSize:"cover"}}>
    <h2>{title}</h2><a href={href}><picture>
      <source media="(max-width: 640px)" srcSet="/phone.jpg"/>
      <img width={640} height={300} src="/wide.jpg" alt="عکس"/>
    </picture></a>
   </section></>;
 };
 export default Banner;`;
 for(const bad of [
   'export default function Banner({name}){ return <p>{name}</p> }',
   'export const Banner=()=> <div style={{backgroundImage:"url(javascript:bad)"}}>عنوان</div>',
   '<picture><source srcSet="/a.jpg 1x, /b.jpg 2x"/><img src="/c.jpg"/></picture>',
   'export default function X(){throw Error("DO NOT EXECUTE");return <p>text</p>}',
   'const label=fetch("/test");export default ()=><p>{label}</p>',
   '<p>{product.name}</p>'
 ]){
   assert.notEqual(convert(bad,true,"invalid").status,0);
   assert.deepEqual(snapshot(),after);
   assert.equal(fs.existsSync(path.join(root,"theme/imported-invalid.tsx")),false);
 }
 const draft=convert(complex,false,"responsive");
 assert.equal(draft.status,0,draft.stderr);
 assert.deepEqual(snapshot(),after);
 const applied=convert(complex,true,"responsive");
 assert.equal(applied.status,0,applied.stderr);
 const responsive=JSON.parse(snapshot()[2]).home.sections.at(-1);
 assert.deepEqual(responsive.settings,{image1:"/back.jpg",text2:"بهار",url3:"/shop",image4:"/phone.jpg",image5:"/wide.jpg",text6:"عکس"});
 const responsiveView=compile(path.join(root,"theme/imported-responsive.tsx"),{"@commerce/next-storefront/editable":sdk}).Imported_responsive;
 const renderBanner=()=>renderToStaticMarkup(responsiveView({section:responsive,context:{store:{name:"نمونه"}}}));
 const initial=renderBanner();
 assert.match(initial,/background-image:url\(&quot;\/back.jpg&quot;\)/);
 assert.match(initial,/background-size:cover/);
 assert.match(initial,/<source[^>]*data-commerce-field="image4"[^>]*srcSet="\/phone.jpg"/i);
 assert.match(initial,/<img[^>]*data-commerce-field="image5"[^>]*src="\/wide.jpg"/);
 responsive.settings.image4="/media/mobile.jpg";
 assert.doesNotMatch(renderBanner(),/phone.jpg/);
 assert.match(renderBanner(),/wide.jpg/);
 responsive.settings.image1="/media/bg.jpg";
 assert.doesNotMatch(renderBanner(),/back.jpg/);
 assert.match(renderBanner(),/media\/bg.jpg/);
 assert.match(renderBanner(),/media\/mobile.jpg/);
 responsive.settings.image1="javascript:invalid";
 assert.match(renderBanner(),/background-image:none/);
 const scanFile=path.join(root,"theme/to-scan.tsx");
 fs.writeFileSync(scanFile,complex);
 const scan=spawnSync(process.execPath,["scripts/scan.mjs"],{cwd:root,encoding:"utf8"});
 assert.equal(scan.status,0,scan.stderr);
 assert.match(scan.stdout,/تصویر پس‌زمینه ثابت/);
 assert.doesNotMatch(scan.stdout,/imported-responsive.tsx/);
 fs.unlinkSync(scanFile);
 console.log("PASS exported React, inline background, responsive sources, static analysis and independent replacements");
 const cssFile=path.join(root,"banner.css");
 const cssInput='import "./banner.css"; export default ()=><section className="offer"><h2>پیشنهاد هفته</h2></section>';
 const cssSnapshot=snapshot();
 const outputPath=path.join(root,"theme/imported-cover.css");
 for(const bad of [
   '.offer{background:url(javascript:bad)}',
   '.offer{background:url(/one.png),url(/two.png)}',
   '.missing{background:url(/one.png)}',
   'body{background:url(/other.png)}',
   '@import "global.css"; .offer{color:blue}',
   '.offer{background:url(../secret.png)}'
 ]){
   fs.writeFileSync(cssFile,bad);
   assert.notEqual(convert(cssInput,true,"cover").status,0,bad);
   assert.deepEqual(snapshot(),cssSnapshot);
   assert.equal(fs.existsSync(outputPath),false);
   assert.equal(fs.existsSync(path.join(root,"theme/imported-cover.tsx")),false);
 }
 const cssSource='.offer{background:#123 url("/desktop.svg") center/cover no-repeat;padding:40px}@media (max-width:640px){.offer{background-image:url(/phone.svg);padding:20px}}';
 fs.writeFileSync(cssFile,cssSource);
 const cssPreview=convert(cssInput,false,"cover");
 assert.equal(cssPreview.status,0,cssPreview.stderr);
 assert.deepEqual(snapshot(),cssSnapshot);
 assert.equal(fs.existsSync(outputPath),false);
 fs.writeFileSync(outputPath,"/* previous design */");
 assert.notEqual(convert(cssInput,true,"cover").status,0);
 assert.equal(fs.readFileSync(outputPath,"utf8"),"/* previous design */");
 fs.unlinkSync(outputPath);
 const capabilities=path.join(root,"theme/capabilities.json");
 const originalCapabilities=fs.readFileSync(capabilities);
 fs.writeFileSync(capabilities,JSON.stringify({missing:"/missing-route-for-test"}));
 const rollback=convert(cssInput,true,"cover");
 assert.notEqual(rollback.status,0);
 assert.match(rollback.stderr,/not implemented/);
 assert.deepEqual(snapshot(),cssSnapshot);
 assert.equal(fs.existsSync(outputPath),false);
 assert.equal(fs.existsSync(path.join(root,"theme/imported-cover.tsx")),false);
 fs.writeFileSync(capabilities,originalCapabilities);
 const cssApplied=convert(cssInput,true,"cover");
 assert.equal(cssApplied.status,0,cssApplied.stderr);
 assert.equal(fs.readFileSync(cssFile,"utf8"),cssSource);
 const styles=fs.readFileSync(outputPath,"utf8");
 assert.doesNotMatch(styles,/desktop.svg|phone.svg/);
 const cover=JSON.parse(snapshot()[2]).home.sections.at(-1);
 assert.deepEqual(cover.settings,{image1:"/desktop.svg",image2:"/phone.svg",text3:"پیشنهاد هفته"});
 const coverView=compile(path.join(root,"theme/imported-cover.tsx"),{"./imported-cover.css":{},"@commerce/next-storefront/editable":sdk}).Imported_cover;
 const renderCover=()=>renderToStaticMarkup(coverView({section:cover,context:{store:{name:"نمونه"}}}));
 cover.settings.image2="/new-phone.svg";
 const markup=renderCover();
 assert.match(markup,/desktop.svg/);
 assert.match(markup,/new-phone.svg/);
 assert.doesNotMatch(markup,/\/phone.svg/);
 const fixed=path.join(root,"theme/fixed.css");
 fs.writeFileSync(fixed,cssSource);
 const scanCSS=spawnSync(process.execPath,["scripts/scan.mjs"],{cwd:root,encoding:"utf8"});
 assert.equal(scanCSS.status,0,scanCSS.stderr);
 assert.match(scanCSS.stdout,/fixed.css:1 تصویر پس‌زمینه ثابت/);
 assert.doesNotMatch(scanCSS.stdout,/imported-cover.css/);
 console.log("PASS isolated responsive CSS conversion, scanner and no overwrite");
 const beforeList=snapshot();
 for(const bad of [
   'const list=fetch("/products");export default ()=><section>{list.map(x=><p>{x.title}</p>)}</section>',
   'const list=[{title:"first"}];export default ()=><section>{list.map(x=><p>{x.missing}</p>)}</section>',
   'const list=["ok"];export default ()=><section>{list.map(x=>{throw Error();return <p>{x}</p>})}</section>',
   'const list=[{title:"ok"}];export default ()=><section>{list.map(x=><p>{x.title.toUpperCase()}</p>)}</section>',
   'const list=["ok"];export default ()=><section>{list.map(x=><p>{list.map(y=><span>{y}</span>)}</p>)}</section>',
   'const list='+JSON.stringify(Array(16).fill("a"))+';export default ()=><section>{list.map(x=><article><p>{x}</p><p>{x}</p></article>)}</section>'
 ]){
   assert.notEqual(convert(bad,true,"unsupported-list").status,0);
   assert.deepEqual(snapshot(),beforeList);
 }
 const cards=`import Photo from "next/image";
 import Link from "next/link";
 const list=[{title:"First",src:"/first.png",url:"/a"},{title:"Second",src:"/second.png",url:"/b"}] as const;
 export default ()=><section>{list.map(({title,src,url},i)=><Link key={i} href={url}><Photo src={src} alt={title}/><h2>{title}</h2></Link>)}</section>`;
 const listResult=convert(cards,true,"card-list");
 assert.equal(listResult.status,0,listResult.stderr);
 const cardDoc=JSON.parse(snapshot()[2]).home.sections.at(-1);
 const cardView=compile(path.join(root,"theme/imported-card-list.tsx"),{"@commerce/next-storefront/editable":sdk}).Imported_card_list;
 assert.equal(Object.keys(cardDoc.settings).length,8);
 Object.assign(cardDoc.settings,{text4:"Edited",image2:"/uploaded.png",url1:"/new"});
 const cardsHTML=renderToStaticMarkup(cardView({section:cardDoc,context:{}}));
 for(const part of ['src="/uploaded.png"','href="/new"','Edited','Second','src="/second.png"','href="/b"'])assert.ok(cardsHTML.includes(part),part);
 assert.doesNotMatch(cardsHTML,/first.png/);
 console.log("PASS static cards, separate image and link fields, dynamic code rejection and rollback");
 if(process.argv.includes("--browser")){
   const {chromium}=createRequire(path.resolve("admin/package.json"))("playwright");
   const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME_PATH});
   try{
     const page=await browser.newPage();
     const inspector=ts.transpileModule(fs.readFileSync(require.resolve("@commerce/next-storefront/preview"),"utf8"),{
       compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
     }).outputText;
     await page.route("**/*",route=>route.request().resourceType()==="document"
       ?route.fulfill({contentType:"text/html; charset=utf-8",body:`<style>${styles}</style><main data-section-id="banner">${markup}</main>
         <aside class="offer">بخش دیگر</aside><output></output>
         <script>const exports={};const require=()=>({useEffect:mount=>mount()});
         ${inspector}
         window.addEventListener("message",e=>document.querySelector("output").textContent=e.data.field);
         exports.CommercePreviewInspector({adminOrigin:location.origin});</script>`})
       :route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>'}));
     await page.goto("https://theme.example.test/");
     for(const [width,key,image,padding] of [[1280,"image1","desktop.svg","40px"],[390,"image2","new-phone.svg","20px"]]){
       await page.setViewportSize({width,height:800});
       const banner=page.locator("section.offer");
       assert.deepEqual(await banner.evaluate(el=>[getComputedStyle(el).backgroundImage,getComputedStyle(el).paddingTop]),['url("https://theme.example.test/'+image+'")',padding]);
       assert.equal(await page.locator("aside").evaluate(el=>getComputedStyle(el).backgroundImage),"none");
       await banner.click({position:{x:10,y:10}});
       await page.waitForFunction(value=>document.querySelector("output").textContent===value,key);
       await page.locator("h2").click();
       await page.waitForFunction(()=>document.querySelector("output").textContent==="text3");
     }
     console.log("PASS browser picks the matching CSS field at 1280 and 390 px, nested text and unrelated sections preserved");
   }finally{await browser.close()}
 }
}finally{fs.rmSync(root,{recursive:true,force:true})}
