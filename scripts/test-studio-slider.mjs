// Run with a fresh extracted kit. Optionally set THEME_TRANSFER_FIXTURE for the Go contract test.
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
  const {inspectSection}=await import(pathToFileURL(path.resolve("scripts/project-review.mjs")));
  const options={kind:"home",id:"slide-test",file:"test.html",label:"پیشنهادها"};
  const html='<section class="carousel">'+[1,2].map(n=>`<a href="/sale-${n}"><img src="/pilot/home-${n}.svg" alt=""><h2>عنوان ${n}</h2><p>متن ${n}</p></a>`).join("")+'</section>';
  const before=fs.readFileSync("theme/pages.json","utf8");
  for(const invalid of [
    html.replace("<h2>","<img src='/extra.png'><h2>"),
    html.replace('alt=""','alt="توضیح متفاوت"'),
    html.replace("/sale-1","javascript:bad()"),
    html.replace("</section>","<h3>More</h3></section>"),
    html.replace("<h2>","<script>throw 1</script><h2>"),
    html.replace("/pilot/home-1.svg","relative.png")
  ]){
    fs.writeFileSync(options.file,invalid);
    assert.throws(()=>convert({...options,slider:true,apply:true}));
    assert.equal(fs.readFileSync("theme/pages.json","utf8"),before);
    assert(!fs.existsSync("theme/imported-slide-test.tsx"));
  }
  fs.writeFileSync(options.file,html);
  assert.equal(convert(options).slideCount,2);
  const inspection=inspectSection({kind:"home",jsx:{name:"slider.html",text:html}},()=>convert(options));
  assert.equal(inspection.slideCount,2);
  assert.equal(inspection.status,"convertible");
  assert.equal(convert(options).slider,false);
  fs.writeFileSync("list.tsx",`const list=${JSON.stringify(Array.from({length:30},(_,i)=>({img:"/b"+i+".png",url:"/sale-"+i})))} as const;
    export default function Offers(){return <div>{list.map(item=><a key={item.url} href={item.url}><img src={item.img}/></a>)}</div>}`);
  const many={...options,file:"list.tsx",id:"many"};
  assert.equal(convert(many).sliderOnly,true);
  assert.throws(()=>convert({...many,apply:true}));
  assert.equal(convert({...many,slider:true,apply:true}).slideCount,30);
  const read=()=>JSON.parse(fs.readFileSync("theme/pages.json")).home.sections.at(-1);
  assert.equal(read().blocks[29].href,"/sale-29");
  const connected=inspectSection({kind:"home",jsx:{name:"imported-many.tsx",text:fs.readFileSync("theme/imported-many.tsx","utf8")}});
  assert.equal(connected.status,"connected");
  server=spawn(process.execPath,["scripts/studio.mjs"],{cwd,stdio:["ignore","pipe","inherit"]});
  const [line]=await once(server.stdout,"data",{signal:AbortSignal.timeout(12000)});
  const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME_PATH});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(7500);
  page.on("pageerror",console.error);
  await page.goto(url);
  await page.click("#sliderSample");
  await page.click("#source button:not([type=button])");
  await expect(page.locator("#sliderCount")).toContainText("۲ اسلاید");
  await page.setInputFiles("#files",path.resolve(options.file));
  await page.fill("#title",options.label);
  await page.click("#source button:not([type=button])");
  await expect(page.locator("#asSlider")).toHaveValue("no");
  await page.selectOption("#asSlider","yes");
  await page.selectOption("#slideIndex","1");
  await expect(page.frameLocator("#stage iframe").locator("strong")).toHaveText("عنوان 2");
  await page.locator("#sliderChoice").scrollIntoViewIfNeeded();
  await page.screenshot({path:"/tmp/slider-import-mobile.png"});
  await page.click("#apply");
  await expect(page.locator("#result")).toContainText("۲ اسلاید");
  assert.deepEqual(read().blocks[1],{id:"slide-2",title:"عنوان 2",text:"متن 2",href:"/sale-2",image:"/pilot/home-2.svg"});
  await page.selectOption("#sections",read().id);
  await page.click("#openSection");
  await page.click('input[name="slide2_title"]');
  await page.fill("#value","عنوان تازه");
  await page.click("#apply");
  await expect(page.locator("#success")).toContainText("تغییرات بخش ذخیره شد");
  assert.equal(read().blocks[1].title,"عنوان تازه");
  assert.equal(read().blocks[0].title,"عنوان 1");
  if(process.env.THEME_PAGE_FIXTURE){
    const {saveContentPage,pageLibrary}=await import(pathToFileURL(path.resolve("scripts/saved-sections.mjs")));
    saveContentPage({revision:pageLibrary().revision,key:"offers",title:"پیشنهادها",description:"",noindex:false,create:true});
    convert({...options,id:"page-slides",kind:"page:offers",slider:true,apply:true});
    const {checkProject}=await import(pathToFileURL(path.resolve(kit,"node_modules/@commerce/next-storefront/theme-validation.mjs")));
    fs.writeFileSync(path.resolve(root,process.env.THEME_PAGE_FIXTURE),JSON.stringify(checkProject(cwd)));
  }
  console.log("PASS slider HTML import, 30-item TSX map, invalid input, mobile save and reopen");
}finally{
  await browser?.close();
  server?.kill();
  process.chdir(root);
  fs.rmSync(cwd,{recursive:true,force:true});
}
