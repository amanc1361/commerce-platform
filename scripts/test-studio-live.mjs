// Run against a temporary kit containing an about page with a "copy" text section.
// INTERNAL_API_URL should be the public sandbox endpoint without credentials.
import assert from "node:assert/strict";
import http from "node:http";
import {spawn} from "node:child_process";
import {createRequire} from "node:module";
import {once} from "node:events";
import path from "node:path";
const {chromium}=createRequire(path.resolve("admin/package.json"))("playwright");
const kit=path.resolve(process.argv[2]);
// Optional in-memory product for an otherwise empty local public catalog.
// No seed records or admin credentials are needed.
let fixture;
const env={...process.env};
if(process.argv.includes("--sample-product")){
  const api=new URL(process.env.INTERNAL_API_URL);
  const item={id:"test-product",name:"نمونهٔ موقت پیش‌نمایش",slug:"sample-preview",description:"متن محصول آزمایشی",purchasable:false,variants:[],specifications:[]};
  fixture=http.createServer(async(req,res)=>{
    const url=new URL(req.url,"http://127.0.0.1");
    if(req.method!=="GET"||!url.pathname.startsWith("/api/v1/")){res.writeHead(405);res.end();return}
    if(["/api/v1/products","/api/v1/products/"+item.slug].includes(url.pathname)){
      res.setHeader("Content-Type","application/json");
      res.end(JSON.stringify({data:url.pathname.endsWith(item.slug)?item:[item]}));return;
    }
    try{
      const data=await fetch(api.origin+url.pathname+url.search);
      res.writeHead(data.status,{"Content-Type":"application/json"});
      res.end(await data.text());
    }catch{res.writeHead(502);res.end()}
  });
  fixture.listen(0,"127.0.0.1");
  await once(fixture,"listening");
  env.INTERNAL_API_URL="http://127.0.0.1:"+fixture.address().port+"/api/v1";
}
const child=spawn(process.execPath,["scripts/studio.mjs","--design"],{cwd:kit,env,stdio:["ignore","pipe","inherit"]});
let browser;
try{
  const [line]=await once(child.stdout,"data",{signal:AbortSignal.timeout(15000)});
  child.stdout.pipe(process.stdout);
  const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME_PATH});
  const page=await browser.newPage({viewport:{width:1360,height:940}});
  page.setDefaultTimeout(40000);
  page.on("pageerror",error=>console.error(error.message.slice(0,200)));
  page.on("response",response=>{if(response.status()>=400)console.error(response.status(),new URL(response.url()).pathname)});
  await page.goto(url);
  const frame=page.frameLocator("#liveFrame");
  await page.selectOption("#pageSelect","page:about");
  await page.click("#fullPreview");
  const field=frame.locator('[data-section-id="copy"] [data-commerce-field="title"]');
  await field.waitFor();
  await page.selectOption("#liveSize","390px");
  assert.equal(await page.locator("#liveFrame").evaluate(el=>el.offsetWidth),390);
  await page.waitForFunction(()=>document.querySelector("#liveNote").textContent.includes("آخرین ذخیره"));
  await frame.locator('header [data-commerce-store="brand"]').click();
  await page.waitForFunction(()=>document.querySelector("#liveNote").textContent.includes("نام و لوگو"));
  await field.click();
  await page.waitForSelector("#edit",{timeout:6000});
  assert.equal(await page.locator("#edit").getAttribute("data-key"),"title");
  const original=await page.inputValue("#value");
  await page.fill("#value",original+" ویرایش");
  await page.click("#apply");
  await page.waitForSelector("#done");
  await page.click("#fullPreview");
  await field.waitFor();
  assert.equal(await field.textContent(),original+" ویرایش");
  await page.click("#closePreview");
  await page.selectOption("#pageSelect","home");
  await page.click("#fullPreview");
  await frame.locator('[data-section-id="welcome"]').waitFor();
  await page.waitForFunction(()=>document.querySelector("#liveNote").textContent.includes("آخرین ذخیره"));
  await page.screenshot({path:path.join(kit,"live-store.png")});
  console.log("PASS full Next preview, mobile width, field selection, save and second preview, home");
  for(const kind of ["category","product"]){
    await page.click("#closePreview");
    await page.selectOption("#pageSelect",kind);
    await page.click("#fullPreview");
    await page.waitForFunction(()=>!document.querySelector("#liveNote").textContent.includes("اتصال به فروشگاه محلی"));
    const count=await page.locator("#liveChoice option").count();
    if(count){
      await frame.locator("[data-section-id]").first().waitFor();
      if(kind==="product"&&fixture){
        await frame.getByText("نمونهٔ موقت پیش‌نمایش",{exact:true}).first().waitFor();
        await page.waitForFunction(()=>document.querySelector("#liveNote").textContent.includes("آخرین ذخیره"));
        await frame.locator('[data-section-id="description"] [data-commerce-field="title"]').click();
        await page.waitForSelector("#edit");
        assert.equal(await page.inputValue("#value"),"معرفی محصول");
        console.log("PASS product sample selection, fixture only");
      }
      console.log("PASS",kind,count);
    }else console.log("No public samples",kind,await page.textContent("#liveNote"));
  }
}finally{
  await browser?.close();
  child.kill();
  fixture?.close();
}
