// Run with the path of a generated designer kit after npm ci.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
import {pathToFileURL} from "node:url";
const kit=path.resolve(process.argv[2]);
const require=createRequire(path.join(kit,"package.json"));
const ts=require("typescript");
const {renderToStaticMarkup}=require("react-dom/server");
const {convert}=await import(pathToFileURL(path.join(kit,"scripts/conversion.mjs")));
const cwd=process.cwd();
const root=fs.mkdtempSync(path.join(kit,".html-test-"));
try{
  for(const name of ["theme","app","scripts"])fs.cpSync(path.join(kit,name),path.join(root,name),{recursive:true});
  process.chdir(root);
  const snapshot=()=>fs.readdirSync("theme").map(file=>[file,fs.readFileSync("theme/"+file,"utf8")]);
  const before=snapshot();
  const options={file:"sample.html",kind:"home",id:"html-test",label:"پوشاک",apply:true};
  for(const bad of [
    '<script>stop()</script><p>test</p>', '<div onclick="x()">hello</div>',
    '<a href="javascript:alert(1)">bad</a>', '<img src="relative.jpg">',
    '<link rel="stylesheet" href="../a.css"><p>hello</p>', '<form>test</form>',
    '<img src="/a.png" src="/b.png">','<style>body{display:none}</style><p>test</p>'
  ]){
    fs.writeFileSync(options.file,bad);
    assert.throws(()=>convert(options));
    assert.deepEqual(snapshot(),before);
  }
  convert({...options,file:"scripts/look.html"});
  const section=JSON.parse(fs.readFileSync("theme/pages.json","utf8")).home.sections.at(-1);
  assert.equal(section.settings.text3,"بهار & تابستان");
  Object.assign(section.settings,{image1:"/merchant.png",text2:"عکس فروشنده",text3:"پاییز",url5:"/new"});
  function compile(file,imports={}){
    const js=ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{
      jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022
    }}).outputText;
    const out={};
    new Function("exports","require",js)(out,key=>imports[key]||require(key));
    return out;
  }
  const {reference}=compile(require.resolve("@commerce/theme-reference"),{
    "@commerce/storefront-contract":compile(require.resolve("@commerce/storefront-contract"))
  });
  const context={category:{name:"پوشاک"},store:{name:"ویترین"},product:{specifications:[{name:"رنگ",value:"سبز"}]}};
  for(const [type,settings,expected] of [
    ["product-grid",{title:"{{category.name}}"},"پوشاک"],
    ["hero",{label:"{{store.name}}",href:"/shop"},'data-commerce-field="label">ویترین'],
    ["specifications",{title:"{{store.name}}"},"ویترین"]
  ]){
    const rendered=renderToStaticMarkup(reference.sections[type]({section:{settings},context}));
    assert.ok(rendered.includes(expected),rendered);
    assert.ok(!rendered.includes("{{"));
  }
  const sdk=compile(require.resolve("@commerce/next-storefront/editable"),{
    "@commerce/storefront-contract":compile(require.resolve("@commerce/storefront-contract"))
  });
  const view=compile("theme/imported-html-test.tsx",{
    "@commerce/next-storefront/editable":sdk,"./imported-html-test.css":{}
  }).Imported_html_test;
  const html=renderToStaticMarkup(view({section,context:{}}));
  for(const value of ['src="/merchant.png"','alt="عکس فروشنده"','href="/new"','پاییز','data-commerce-field="text3"','dir="rtl"'])
    assert.ok(html.includes(value),value);
  assert.doesNotMatch(html,/تابستان|commerce-mark/);
  console.log("PASS HTML to editable React, merchant overrides and 8 rejected inputs without theme writes");
}finally{
  process.chdir(cwd);
  fs.rmSync(root,{recursive:true,force:true});
}
