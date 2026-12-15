import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {pathToFileURL} from "node:url";
const kit=path.resolve(process.argv[2]);
const {chromium,expect}=createRequire(path.resolve("admin/package.json"))("@playwright/test");
const root=process.cwd();
const cwd=fs.mkdtempSync(path.join(kit,".slider-test-"));
let server,browser;
try{
  for(const name of ["app","theme","scripts","public"])fs.cpSync(path.join(kit,name),path.join(cwd,name),{recursive:true});
  if(process.env.TEST_LOCAL_STUDIO)fs.cpSync(path.resolve("scripts/designer-kit"),path.join(cwd,"scripts"),{recursive:true});
  process.chdir(cwd);
  const {convert}=await import(pathToFileURL(path.resolve("scripts/conversion.mjs")));
  const read=file=>fs.readFileSync(file,"utf8");
  const opts={id:"exclusive",kind:"home",label:"پیشنهادها",file:"scripts/slider.html"};
  const html=read(opts.file),css=read("scripts/slider.css");
  const before=read("theme/pages.json");
  assert.equal(convert(opts).canPreserve,true);
  for(const changed of [html.replace('class="promo"','class="promo large"'),html.replace("<h2","<h3").replace("</h2","</h3"),html.replace('class="shot"','class="shot" id="single"')]){
    fs.writeFileSync("scripts/mixed.html",changed);
    const mixed={...opts,file:"scripts/mixed.html"};
    assert.equal(convert(mixed).canPreserve,false);
    assert.throws(()=>convert({...mixed,apply:true,slider:true,preserve:true}),/حفظ طرح/);
    assert.equal(read("theme/pages.json"),before);
  }
  const input='const list=[{src:"/first.png",title:"A"},{src:"/second.png",title:"B"}]; export default ()=><section><ul>{list.map(item=><li key={item.src}><img src={item.src}/><strong>{item.title}</strong></li>)}</ul></section>';
  fs.writeFileSync("list.tsx",input);
  convert({...opts,file:"list.tsx",id:"list",slider:true,preserve:true,apply:true});
  assert.match(read("theme/imported-list.tsx"),/section.blocks\?\.map/);
  server=spawn(process.execPath,["scripts/studio.mjs"],{cwd,stdio:["ignore","pipe","inherit"]});
  const [line]=await once(server.stdout,"data",{signal:AbortSignal.timeout(12000)});
  const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME_PATH});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(7500);
  await page.goto(url);
  await page.click("#sliderSample");
  await expect(page.locator("#selection")).toContainText("slider.html");
  await page.evaluate(()=>document.querySelector("#slug").value="exclusive");
  await page.click("#source button:not([type=button])");
  await page.selectOption("#asSlider","preserve");
  await expect(page.frameLocator("#stage iframe").locator(".promo")).toHaveCount(2);
  await page.click("#apply");
  await expect(page.locator("#result")).toContainText("۲ اسلاید");
  const section=JSON.parse(read("theme/pages.json")).home.sections.at(-1);
  assert.equal(section.id,opts.id);
  const local=createRequire(path.join(kit,"package.json"));
  const ts=local("typescript");
  function compile(file,imports={}){
    const js=ts.transpileModule(read(file),{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    const out={};
    new Function("exports","require",js)(out,key=>imports[key]||local(key));
    return out;
  }
  const {Imported_exclusive}=compile("theme/imported-exclusive.tsx",{
    "@commerce/storefront-contract":compile(local.resolve("@commerce/storefront-contract")),"./imported-exclusive.css":{}
  });
  const render=()=>local("react-dom/server").renderToStaticMarkup(Imported_exclusive({section}));
  const outputCSS=read("theme/imported-exclusive.css");
  const visual=await browser.newPage();
  await visual.route("https://layout.test/**",route=>{
    const file=new URL(route.request().url()).pathname;
    return /^\/pilot\/home-[12]\.svg$/.test(file)?route.fulfill({contentType:"image/svg+xml",body:read("public"+file)}):route.abort();
  });
  for(const width of [390,1280]){
    await visual.setViewportSize({width,height:700});
    const boxes=()=>visual.locator(".carousel, .carousel *").evaluateAll(nodes=>nodes.map(el=>{
      const {x,y,width,height}=el.getBoundingClientRect();
      return [el.tagName,x,y,width,height];
    }));
    const capture=async(markup,style,label)=>{
      await visual.setContent('<!doctype html><base href="https://layout.test/"><style>body{margin:0;font:16px sans-serif}'+style+'</style>'+markup);
      await visual.evaluate(()=>Promise.all(Array.from(document.images,image=>image.decode())));
      return visual.locator(".carousel").screenshot({path:process.env.LAYOUT_IMAGES?path.join(process.env.LAYOUT_IMAGES,label+"-"+width+".png"):undefined});
    };
    const source=await capture(html.replace(/<link[^>]+>/,""),css,"source");
    const expected=await boxes();
    const managed=await capture(render(),outputCSS,"managed");
    assert.deepEqual(await boxes(),expected);
    const diff=await visual.evaluate(async urls=>{
      const [a,b]=await Promise.all(urls.map(async url=>{
        const img=new Image();
        img.src=url;
        await img.decode();
        const canvas=document.createElement("canvas");
        canvas.width=img.width;
        canvas.height=img.height;
        const ctx=canvas.getContext("2d");
        ctx.drawImage(img,0,0);
        return ctx.getImageData(0,0,img.width,img.height).data;
      }));
      let pixels=0,delta=0;
      for(let i=0;i<a.length;i+=4){
        const d=Math.max(...[0,1,2,3].map(c=>Math.abs(a[i+c]-b[i+c])));
        if(d>0)pixels++;
        delta=Math.max(delta,d);
      }
      return {pixels,delta};
    },[source,managed].map(data=>"data:image/png;base64,"+data.toString("base64")));
    console.log("Chrome comparison",width,diff);
    // Allow isolated rounding differences on antialiased edges only.
    assert(diff.pixels<=10&&diff.delta<=3,"render changed at "+width);
  }
  const first=visual.locator(".promo").first();
  await first.hover();
  await expect(first).toHaveCSS("animation-name","commerce-exclusive-liftCard");
  await expect(first).toHaveCSS("transform","matrix(1, 0, 0, 1, 0, -4)");
  section.blocks.reverse();
  section.blocks[0].title="تازه";
  section.blocks.push({...section.blocks[0],id:"copy",image:"/third.png",href:"/third"});
  await visual.setContent('<section data-section-id="exclusive">'+render()+'</section>');
  const inspector=ts.transpileModule(read(local.resolve("@commerce/next-storefront/preview")),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  }).outputText;
  await visual.addScriptTag({content:`
    const exports={},require=()=>({useEffect:mount=>mount()});
    ${inspector}
    window.addEventListener("message",e=>window.selection=e.data);
    exports.CommercePreviewInspector({adminOrigin:"*"});
  `});
  for(const [selector,field] of [[".shot","image"],[".caption","title"],[".summary","text"]]){
    await visual.locator(selector).first().click();
    await expect.poll(()=>visual.evaluate(()=>window.selection)).toMatchObject({
      type:"commerce:select-section",id:"exclusive",blockId:"slide-2",blockField:field
    });
  }
  await page.selectOption("#sections",section.id);
  await page.click("#openSection");
  await page.click('input[name="slide2_title"]');
  await page.fill("#value","عنوان ویرایش‌شده");
  await page.click("#apply");
  await expect(page.locator("#success")).toContainText("تغییرات بخش ذخیره شد");
  assert.equal(JSON.parse(read("theme/pages.json")).home.sections.at(-1).blocks[1].title,"عنوان ویرایش‌شده");
  assert.equal(read("theme/imported-exclusive.css"),outputCSS);
  console.log("PASS preview targets after reorder and Studio edits with original CSS");
  await expect(visual.locator(".promo")).toHaveCount(3);
  await expect(visual.locator(".caption").first()).toHaveText("تازه");
  await expect(visual.locator(".promo").last()).toHaveAttribute("href","/third");
  await expect(visual.locator(".shot").last()).toHaveAttribute("data-commerce-block-field","image");
  await expect(visual.locator(".shot").last()).toHaveAttribute("src","/third.png");
  console.log("PASS scoped animation, reordered, edited and added slides");
}finally{
  await browser?.close();
  server?.kill();
  process.chdir(root);
  fs.rmSync(cwd,{recursive:true,force:true});
}
