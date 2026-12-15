// Only run against a disposable devbox on the loopback ports below.
// Requires an isolated .env, compose.yaml and a gallery build exported with CARD_PROJECT.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";

import {createRequire} from "node:module";
const {chromium,expect}=createRequire(path.resolve("admin/package.json"))("@playwright/test");
const root=path.resolve(process.argv[2]);
assert.match(path.basename(root),/^commerce-three-26-[a-z0-9]+$/);
const password=fs.readFileSync(path.join(root,".env"),"utf8").match(/^ADMIN_PASSWORD=(.+)$/m)[1];
const adminOrigin="http://localhost:45919",shopOrigin="http://localhost:45922";
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME_PATH});
const admin=await browser.newPage({baseURL:adminOrigin,viewport:{width:1540,height:940}});
const shop=await browser.newPage({baseURL:shopOrigin});
admin.setDefaultTimeout(12000);
admin.on("response",r=>{if(r.status()>=400)console.log(r.status(),new URL(r.url()).pathname)});
async function api(url,data,method=data?"POST":"GET"){
 const res=await admin.request.fetch("/api/v1"+url,{method,data,maxRedirects:0});
 const body=await res.json();
 if(!res.ok())throw Error(url+" "+res.status()+" "+body.error?.message);
 return body.data;
}
const templates="/admin/storefront/templates";
const toolbar=admin.locator(".sf-builder-toolbar");
const button=name=>toolbar.getByRole("button",{name,exact:true});
const frame=admin.frameLocator("iframe[title='پیش‌نمایش واقعی فروشگاه']");
const compose=["compose","-p",path.basename(root),"-f",path.join(root,"compose.yaml"),"--env-file",path.join(root,".env")];
const db=()=>JSON.parse(execFileSync("docker",[...compose,"exec","-T","postgres","psql","-U","commerce","-d","commerce","-Atc","select draft from storefront_templates where kind='home' and key='default'"],{encoding:"utf8"}));
try{
 const read=name=>JSON.parse(fs.readFileSync(path.join(root,"gallery/theme",name+".json")));
 const manifest=read("manifest"),document=read("pages").home;
 assert.equal(manifest.id,"gallery");
 const section=document.sections.at(-1),id=section.id;
 const title="#section-"+id+' [data-commerce-field="text8"]';
 const photo="#section-"+id+' [data-commerce-field="image6"]';
 const updated="مجموعهٔ زمستانی گالری";
 const view=async(text,url)=>{
   const response=await shop.goto("/");
   assert.equal(response.status(),200);
   await expect(shop.locator(title)).toHaveText(text);
   await expect(shop.locator(photo)).toHaveAttribute("src",url);
   await shop.locator(photo).evaluate(img=>img.decode());
   await expect(shop.locator("#section-"+id+' [data-commerce-field="text4"]')).toHaveText("بهار");
 };
 const postgres=execFileSync("docker",[...compose,"ps","-q","postgres"],{encoding:"utf8"}).trim();
 assert.ok(postgres);
 for(const [service,port] of [["admin",45919],["gateway",45920],["test-shop",45922]]){
   const containers=execFileSync("docker",["ps","--filter","label=com.docker.compose.project="+path.basename(root),"--filter","label=com.docker.compose.service="+service,"--format","{{.Ports}}"],{encoding:"utf8"});
   assert.ok(containers.includes("127.0.0.1:"+port+"->"));
 }
 await api("/auth/password",{username:"devbox-admin",password});
 const home=(await api(templates)).find(t=>t.kind==="home"&&t.key==="default");
 if(!home)await api("/admin/storefront/themes",manifest);
 else assert.equal(home.document.theme,manifest.id);
 const t=home?await api(templates+"/"+home.id,{revision:home.revision,document},"PUT"):
   await api(templates,{name:"خانه گالری",kind:"home",key:"default",document});
 const route=templates+"/"+t.id;
 assert.deepEqual(db(),t.document);
 await api(route+"/publish",{revision:t.revision});
 const initial=await api(route);
 await view(section.settings.text8,section.settings.image6);
 console.log("PASS gallery storefront loads published home from API");
 await admin.goto("/admin/theme-content");
 await toolbar.locator("select").first().selectOption(t.id);
 await button("پیش‌نمایش").click();
 await expect(frame.locator(title)).toHaveText(section.settings.text8);
 await frame.locator(title).click();
 const field=admin.locator("#"+id+"-text8");
 await expect(field).toBeFocused();
 await field.fill(updated);
 await frame.locator(photo).click();
 const input=admin.locator("#"+id+"-image6");
 await expect(input).toBeFocused();
 const buffer=await shop.locator(title).screenshot();
 await input.setInputFiles({name:"gallery.png",mimeType:"image/png",buffer});
 await expect(admin.locator(".sf-content-image-preview img[src*='/media/']")).toHaveCount(1);
 await button("ذخیره پیش‌نویس").click();
 await expect(frame.locator(title)).toHaveText(updated);
 const draft=(await api(route)).document;
 assert.deepEqual(db(),draft);
 const image=draft.sections.at(-1).settings.image6;
 assert.match(image,/\/media\//);
 assert.deepEqual(draft.sections.at(-1).settings,{...section.settings,text8:updated,image6:image});
 await view(section.settings.text8,section.settings.image6);
 console.log("PASS admin edits second title/image only, PostgreSQL draft equals API, public home unchanged");
 await button("انتشار").click();
 await admin.getByRole("button",{name:"تأیید انتشار"}).click();
 await expect(admin.locator(".sf-builder-confirm")).toHaveCount(0);
 await view(updated,image);
 await shop.locator("#section-"+id).screenshot({path:path.join(root,"published.png")});
 console.log("PASS published title, uploaded image decoded, first card intact");
 if(process.env.RESTART_GALLERY==="1"){
   execFileSync("docker",[...compose,"-f",path.join(root,"isolated.yaml"),"-f",path.resolve("scripts/three-themes.compose.yaml"),"restart","backend","test-shop"],{
     env:{...process.env,THEME_OUTPUT:path.join(root,"gallery/.next/standalone"),THEME_ID:"gallery"}
   });
   await expect.poll(async()=>{try{return (await shop.request.get("http://localhost:45920/readyz")).ok()}catch{return false}},{timeout:30000}).toBe(true);
   await expect.poll(async()=>{try{return (await shop.request.get("/")).ok()}catch{return false}},{timeout:30000}).toBe(true);
   await browser.newPage({baseURL:shopOrigin}).then(async fresh=>{
     await fresh.goto("/");
     await expect(fresh.locator(title)).toHaveText(updated);
     await expect(fresh.locator(photo)).toHaveAttribute("src",image);
     await fresh.locator(photo).evaluate(img=>img.decode());
     await fresh.close();
   });
   assert.deepEqual(db(),draft);
   console.log("PASS published content and media survive backend and shop restart");
 }
 const published=await api(route);
 const restored=await api(route+"/restore",{revision:published.revision,release_id:initial.published_release_id});
 await view(updated,image);
 await api(route+"/publish",{revision:restored.revision});
 await view(section.settings.text8,section.settings.image6);
 assert.deepEqual(db(),initial.document);
 console.log("PASS restore as draft, republish and verify original home in database and browser");
} catch(e){
 console.error((await admin.locator("body").innerText().catch(()=>"")).slice(-400));
 throw e;
} finally{await browser.close()}
