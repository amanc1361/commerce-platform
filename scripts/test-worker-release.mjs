// Run only against the isolated commerce-worker33 fixture.
import fs from "node:fs";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createRequire} from "node:module";
const {chromium,request,expect}=createRequire(process.cwd()+"/admin/package.json")("@playwright/test");
const migration=process.argv.includes("--migration");
const version=migration?"1.3.0":"1.2.0";
const dir="/tmp/commerce-worker33";
assert.equal(JSON.parse(fs.readFileSync(dir+"/fixture.json","utf8")).purpose,"disposable worker release acceptance");
const env=Object.fromEntries(fs.readFileSync(dir+"/store.env","utf8").trim().split("\n").map(l=>l.split(/=(.*)/s).slice(0,2)));
const client=await request.newContext({baseURL:"http://localhost:46000/api/v1"});
const browser=await chromium.launch({executablePath:"/opt/google/chrome/chrome"});
let worker,watcher;
function startWorker(){
 return spawn(dir+"/theme-worker",[],{cwd:dir,env:{...process.env,DATABASE_URL:"postgres://commerce:"+env.DB_PASSWORD+"@127.0.0.1:46003/commerce?sslmode=disable",PUBLIC_URL:"http://localhost:46002",ADMIN_ORIGIN:"http://localhost:46001"},stdio:["ignore",fs.openSync(dir+"/worker.log","a"),"inherit"]});
}
async function api(path,data,method=data?"POST":"GET",headers){
 const res=await client.fetch("http://localhost:46000/api/v1"+path,{method,data,headers});
 const json=await res.json();
 assert(res.ok(),path+" "+res.status()+" "+JSON.stringify(json.error));
 return json.data;
}
async function wait(id,state){
 await expect.poll(async()=>{
   const entries=await api("/admin/storefront/imports");
   const entry=entries.find(e=>e.id===id);
   if(entry.state==="failed"&&!entry.operation)throw Error(entry.message);
   return entry.state;
 },{timeout:180000,intervals:[1000,2000]}).toBe(state);
 return (await api("/admin/storefront/imports")).find(e=>e.id===id);
}
try{
 await api("/auth/password",{username:"devbox-admin",password:env.ADMIN_PASSWORD});
 const manifest=JSON.parse(fs.readFileSync(dir+"/v1/theme/manifest.json"));
 const document=JSON.parse(fs.readFileSync(dir+"/v1/theme/pages.json")).home;
 const last=document.sections.at(-1);
 last.settings.text8="عنوان فروشنده";
 await api("/admin/storefront/themes",manifest);
 const existing=(await api("/admin/storefront/templates")).find(t=>t.kind==="home"&&t.key==="default");
 const template=existing?await api("/admin/storefront/templates/"+existing.id,{revision:existing.revision,document},"PUT"):await api("/admin/storefront/templates",{name:"خانه",kind:"home",key:"default",document});
 const route="/admin/storefront/templates/"+template.id;
 await api(route+"/publish",{revision:template.revision});
 const migrated=[];
 if(migration){
   const initialPages=JSON.parse(fs.readFileSync(dir+"/v1/theme/pages.json"));
   for(const kind of ["product","category","page"]){
     const key=kind==="page"?"about":"default";
     const doc=initialPages[kind];
     doc.seo.title="سئوی فروشنده "+kind;
     const copy=doc.sections.find(s=>s.type==="text"||s.type==="hero");
     copy.settings[kind==="category"?"label":"title"]="متن فروشنده "+kind;
     const old=(await api("/admin/storefront/templates")).find(t=>t.kind===kind&&t.key===key);
     const t=old?await api("/admin/storefront/templates/"+old.id,{revision:old.revision,document:doc},"PUT"):
       await api("/admin/storefront/templates",{name:kind,kind,key,document:doc});
     await api("/admin/storefront/templates/"+t.id+"/publish",{revision:t.revision});
     migrated.push({id:t.id,document:doc});
   }
 }
 const page=await browser.newPage();
 // PageRenderer uses id="section-…" on production wrappers.
 const heading="#section-"+last.id+' [data-commerce-field="text8"]';
 const newHeading=migration?heading.replace("text8","heading"):heading;
 await page.goto("http://localhost:46002");
 await expect(page.locator(heading)).toHaveText("عنوان فروشنده");
 const photo="#section-"+last.id+' [data-commerce-field="image6"]';
 const original=await page.locator(photo).getAttribute("src");
 const imageBytes=await (await page.request.get("http://localhost:46002"+original)).body();
 worker=startWorker();
 await expect.poll(async()=>(await api("/admin/storefront/imports/status")).online,{timeout:15000}).toBe(true);
 const previous=(await api("/admin/storefront/imports")).find(e=>e.package.version===version);
 assert(!previous||["uploaded","failed","ready"].includes(previous.state)||previous.operation,
   "Use a fresh disposable fixture. A completed release must not be reused.");
 const imported=previous?.id??await api("/admin/storefront/imports",fs.readFileSync(dir+(migration?"/theme-v3.zip":"/theme-v2.zip")),"POST",{"Content-Type":"application/zip"});
 const id=typeof imported==="string"?imported:imported.id;
 assert(id,JSON.stringify(imported));
 const scopes=migration?["home","product","category","page:about"]:["home"];
 if(!previous?.operation)await api("/admin/storefront/imports/"+id+"/prepare",{scope:scopes});
 const ready=await wait(id,"ready");
 await page.goto(ready.preview_url);
 await expect(page.locator(newHeading)).toHaveText("عنوان فروشنده");
 const plan=await api("/admin/storefront/imports/"+id+"/plan");
 assert(plan.some(p=>p.scope==="home"&&p.compatible),JSON.stringify(plan));
 for(const scope of scopes)assert(plan.some(p=>p.scope===scope&&p.compatible),JSON.stringify(plan));
 let killed=false;
 const journal=dir+"/.store/theme-"+id+"/activate-pending";
 if(migration){
   watcher=fs.watch(dir+"/.store/theme-"+id,()=>{
     if(!killed&&fs.existsSync(journal)){killed=true;worker.kill("SIGKILL");}
   });
 }
 await api("/admin/storefront/imports/"+id+"/activate",{scope:scopes});
 if(migration){
   await expect.poll(()=>killed,{timeout:15000}).toBe(true);
   watcher.close();watcher=undefined;
   await expect.poll(()=>worker.signalCode,{timeout:15000}).toBe("SIGKILL");
   assert(fs.existsSync(journal),"interrupted activation journal missing");
   worker=startWorker();
 }
 await wait(id,"active");
 await page.goto("http://localhost:46002");
 await expect(page.locator(newHeading)).toHaveText("عنوان فروشنده");
 const runtime=await (await page.request.get("http://localhost:46002/api/commerce/manifest")).json();
 assert.equal(runtime.manifest.version,version);
 if(migration){
   assert(!fs.existsSync(journal));
   for(const old of migrated){
     const now=await api("/admin/storefront/templates/"+old.id);
     assert.equal(now.document.theme_version,version);
     assert.deepEqual(now.document.seo,old.document.seo);
     assert.deepEqual(now.document.sections,old.document.sections);
   }
   await page.goto("http://localhost:46002/pages/about");
   await expect(page.getByRole("heading",{name:"متن فروشنده page",exact:true})).toBeVisible();
   await page.goto("http://localhost:46002");
   console.log("PASS four page types, renamed field, merchant SEO and copy, actual SIGKILL after deployment journal and automatic recovery");
 }
 const next=await page.locator(photo).getAttribute("src");
 assert.match(next,/media\/theme-images/);
 assert.deepEqual(await (await page.request.get("http://localhost:46002"+next)).body(),imageBytes);
 await page.screenshot({path:dir+"/upgraded.png"});
 console.log("PASS actual worker prepare/preview/activate, version "+version+", merchant text and original image bytes");
 if(migration){
   const saved=await api(route);
   const edited=structuredClone(saved.document);
   edited.sections.at(-1).settings.heading="ویرایش تازه";
   await api(route,{revision:saved.revision,document:edited},"PUT");
   await api("/admin/storefront/imports/"+id+"/rollback",{});
   await expect.poll(async()=>{
     const entry=(await api("/admin/storefront/imports")).find(e=>e.id===id);
     return entry.operation===""&&entry.state==="active"&&!!entry.message;
   },{timeout:30000}).toBe(true);
   const kept=await api(route);
   assert.equal(kept.document.sections.at(-1).settings.heading,"ویرایش تازه");
   await expect(page.locator(newHeading)).toHaveText("عنوان فروشنده");
   const live=await (await page.request.get("http://localhost:46002/api/commerce/manifest")).json();
   assert.equal(live.manifest.version,version);
   await api(route,{revision:kept.revision,document:saved.document},"PUT");
   console.log("PASS actual rollback refuses conflicting merchant draft without changing live content");
 }
 await api("/admin/storefront/imports/"+id+"/rollback",{});
 await wait(id,"reverted");
 await page.goto("http://localhost:46002");
 await expect(page.locator(heading)).toHaveText("عنوان فروشنده");
 const restored=await (await page.request.get("http://localhost:46002/api/commerce/manifest")).json();
 assert.equal(restored.manifest.version,"1.1.0");
 assert.equal(await page.locator(photo).getAttribute("src"),original);
 if(migration){
   for(const old of migrated){
     const now=await api("/admin/storefront/templates/"+old.id);
     assert.deepEqual(now.document,old.document);
   }
   await page.goto("http://localhost:46002/pages/about");
   await expect(page.getByRole("heading",{name:"متن فروشنده page",exact:true})).toBeVisible();
   console.log("PASS rollback restores all four merchant documents, including SEO and published about page");
 }
 console.log("PASS actual rollback restores version 1.1.0 and original merchant content");
}finally{
 watcher?.close();
 worker?.kill();
 await browser.close();await client.dispose();
}
