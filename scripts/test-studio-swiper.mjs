// Run with a trusted, freshly extracted kit after npm ci.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {pathToFileURL} from "node:url";
const kit=path.resolve(process.argv[2]);
const {chromium,expect}=createRequire(path.resolve("admin/package.json"))("@playwright/test");
const root=process.cwd();
const cwd=fs.mkdtempSync(path.join(kit,".swiper-test-"));
const api=http.createServer((req,res)=>{
 const url=new URL(req.url,"http://localhost");
 const data=url.pathname==="/store-profile"?{name:"فروشگاه آزمایشی"}:
  url.pathname==="/storefront/revision"?{epoch:"test",content:1,catalog:1}:
  url.pathname.includes("/storefront/themes/")?{sections:[{type:"hero",fields:[]},{type:"product-grid",data:"products",fields:[]}]}:[];
 res.writeHead(200,{"content-type":"application/json"});
 res.end(JSON.stringify({data}));
});
let server,browser;
try{
 for(const name of ["app","theme","scripts","public","lib","components","tsconfig.json","next.config.ts","package.json","proxy.ts"])
   fs.cpSync(path.join(kit,name),path.join(cwd,name),{recursive:true});
 if(process.env.TEST_LOCAL_STUDIO)fs.cpSync(path.resolve("scripts/designer-kit"),path.join(cwd,"scripts"),{recursive:true});
 fs.symlinkSync(path.join(kit,"node_modules"),path.join(cwd,"node_modules"),"dir");
 process.chdir(cwd);
 const read=f=>fs.readFileSync(f,"utf8");
 const {convert}=await import(pathToFileURL(path.resolve("scripts/conversion.mjs")));
 const sample=read("scripts/swiper-demo.jsx");
 const before=read("theme/pages.json");
 for(const bad of ['onSlideChange={()=>alert(1)}','modules={[other]}','breakpoints={window.breakpoints}','pagination={{renderBullet:code}}','navigation={{nextEl:".other"}}','speed={process.exit()}','{...props}']){
   fs.writeFileSync("scripts/invalid.jsx",sample.replace("modules={[Navigation,Pagination]}","").replace("navigation pagination={{clickable:true}} speed={350}",bad));
   assert.throws(()=>convert({file:"scripts/invalid.jsx",kind:"home",id:"reject",label:"test",apply:true}));
   assert.equal(read("theme/pages.json"),before);
   assert(!fs.existsSync("theme/imported-reject.tsx"));
 }
 const accepted=sample.replace("Swiper, SwiperSlide","Swiper, SwiperSlide as Card")
   .replaceAll("<SwiperSlide","<Card").replaceAll("</SwiperSlide","</Card")
   .replace("navigation pagination","autoplay={{delay:3000,pauseOnMouseEnter:true}} navigation pagination");
 fs.writeFileSync("scripts/aliased.jsx",accepted);
 const trial=convert({file:"scripts/aliased.jsx",kind:"home",id:"alias",label:"test"});
 assert(trial.swiper&&trial.canPreserve&&trial.slideCount===3);
 console.log("PASS alias, autoplay settings, rejected executable props and unsupported options");
 api.listen(0,"127.0.0.1");
 await once(api,"listening");
 server=spawn(process.execPath,["scripts/studio.mjs","--design"],{cwd,detached:true,stdio:["ignore","pipe","inherit"],
   env:{...process.env,COMMERCE_STUDIO_PORT:"0",INTERNAL_API_URL:"http://127.0.0.1:"+api.address().port}});
 const [line]=await once(server.stdout,"data",{signal:AbortSignal.timeout(12000)});
 server.stdout.pipe(process.stdout);
 const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME_PATH});
 const page=await browser.newPage({viewport:{width:1280,height:910}});
 page.setDefaultTimeout(15000);
 page.on("pageerror",error=>console.error(error.message.slice(0,240)));
 await page.goto(url);
 await page.click("#swiperSample");
 await expect(page.locator("#selection")).toContainText("swiper-demo.jsx");
 await page.evaluate(()=>document.querySelector("#slug").value="season");
 await page.click("#source button:not([type=button])");
 await expect(page.locator("#asSlider")).toHaveValue("preserve");
 await expect(page.locator("#sliderCount")).toContainText("Swiper React");
 await page.click("#apply");
 await expect(page.locator("#result")).toContainText("۳ اسلاید");
 assert.match(read("theme/imported-season.tsx"),/from "swiper\/react"/);
 await page.click("#fullPreview");
 const frame=page.frameLocator("#liveFrame");
 const track=frame.locator("#section-season .swiper");
 await expect(track).toHaveClass(/swiper-initialized/,{timeout:75000});
 await expect(track.locator(".swiper-pagination-bullet")).toHaveCount(2);
 await page.locator("#liveSize").selectOption("390px");
 await expect(track.locator(".swiper-pagination-bullet")).toHaveCount(3);
 await track.locator(".swiper-button-next").click();
 await expect(track.locator(".swiper-slide-active")).toHaveAttribute("data-commerce-block","slide-2");
 await expect(track.locator(".swiper-slide-active .heading")).toHaveText("انتخاب امروز");
 await expect.poll(()=>track.evaluate(el=>el.swiper.animating)).toBe(false);
 if(process.env.SWIPER_CAPTURE)await track.screenshot({path:process.env.SWIPER_CAPTURE});
 await track.locator(".swiper-slide-active .heading").click();
 await expect(page.locator('input[name="slide2_title"]')).toBeFocused();
 await page.fill("#value","انتخاب فردا");
 await page.click("#apply");
 await expect(page.locator("#success")).toContainText("تغییرات بخش ذخیره شد");
 const slides=JSON.parse(read("theme/pages.json")).home.sections.at(-1).blocks;
 assert.equal(slides[1].title,"انتخاب فردا");
 assert.equal(slides[0].title,"تازه‌های خانه");
 await page.click("#fullPreview");
 await expect(track).toHaveClass(/swiper-initialized/,{timeout:30000});
 await track.locator(".swiper-pagination-bullet").nth(1).click();
 await expect(track.locator(".swiper-slide-active .heading")).toHaveText("انتخاب فردا");
 await track.locator(".swiper-slide-active img").click();
 await expect(page.locator('input[name="slide2_image"]')).toBeFocused();
 console.log("PASS real Next, Swiper navigation, breakpoints, live editing and re-opened preview");
}finally{
 await browser?.close();
 if(server?.pid){
   try{process.kill(-server.pid,"SIGTERM")}catch{}
   if(server.exitCode===null&&server.signalCode===null)await once(server,"exit").catch(()=>{});
   await new Promise(resolve=>setTimeout(resolve,900));
 }
 api.close();
 process.chdir(root);
 fs.rmSync(cwd,{recursive:true,force:true});
}
