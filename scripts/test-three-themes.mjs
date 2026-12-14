// Only run against a disposable devbox on the loopback ports below.
// The directory contains the isolated .env and the outputs of build-test-themes.mjs.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";

import {createRequire} from "node:module";
const {chromium,expect}=createRequire(path.resolve("admin/package.json"))("@playwright/test");
const root=path.resolve(process.argv[2]);
assert.match(path.basename(root),/^commerce-three-[a-z0-9-]+$/);
const password=fs.readFileSync(path.join(root,".env"),"utf8").match(/^ADMIN_PASSWORD=(.+)$/m)[1];
const adminOrigin="http://localhost:45919",shopOrigin="http://localhost:45922";
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME_PATH});
const admin=await browser.newPage({baseURL:adminOrigin,viewport:{width:1540,height:940}});
const shop=await browser.newPage({baseURL:shopOrigin});
admin.setDefaultTimeout(12000);
admin.on("response",r=>{if(r.status()>=400)console.log(r.status(),new URL(r.url()).pathname)});
async function api(url,data){
 const res=await admin.request.fetch("/api/v1"+url,{method:data?"POST":"GET",data,maxRedirects:0});
 const body=await res.json();
 if(!res.ok())throw Error(url+" "+res.status()+" "+body.error?.message);
 return body.data;
}
const templates="/admin/storefront/templates";
const toolbar=admin.locator(".sf-builder-toolbar");
const button=name=>toolbar.getByRole("button",{name,exact:true});
const frame=admin.frameLocator("iframe[title='پیش‌نمایش واقعی فروشگاه']");
async function verify(id,previous){
 const cwd=path.join(root,id);
 const read=name=>JSON.parse(fs.readFileSync(path.join(cwd,"theme",name+".json")));
 const manifest=read("manifest"),document=read("pages").page;
 assert.equal(manifest.id,id);
 const block=document.sections.find(s=>s.id===id);
 const original=block.settings.text1;
 const key=id+"-"+Date.now(),updated="تغییر "+manifest.label;
 const output=path.join(cwd,".next/standalone");
 for(const folder of ["public",".next/static","theme"])fs.cpSync(path.join(cwd,folder),path.join(output,folder),{recursive:true});
 const compose=["compose","--env-file",path.join(root,".env"),"-p",path.basename(root),
   "-f",path.resolve(process.argv[3],"compose.yaml")];
 if(fs.existsSync(path.join(root,"isolated.yaml")))compose.push("-f",path.join(root,"isolated.yaml"));
 compose.push("-f",path.resolve("scripts/three-themes.compose.yaml"));
 const options={stdio:"inherit",env:{...process.env,THEME_OUTPUT:output,THEME_ID:id}};
 if(!previous&&id==="atelier")execFileSync("docker",[...compose,"up","-d","--wait","gateway","admin"],options);
 execFileSync("docker",[...compose,"up","-d","--no-deps","--wait","test-shop"],options);
 const capabilities=JSON.parse(fs.readFileSync(path.join(cwd,"public/commerce-editor.json")));
 await expect.poll(async()=>{
   const r=await admin.request.get("/commerce-editor.json");
   return r.ok()?r.json():null;
 },{timeout:15000}).toEqual(capabilities);
 if(previous){
   const {first,last}=previous;
   const current=await api(first.route);
   const draft=await api(first.route+"/restore",{revision:current.revision,release_id:first.release});
   await api(first.route+"/publish",{revision:draft.revision});
   await shop.goto("/pages/"+first.key);
   await expect(shop.locator(first.title)).toHaveText(first.updated);
   await expect(shop.locator(first.image)).toHaveAttribute("src",first.src);
   await shop.locator(first.image).evaluate(img=>img.decode());
   await expect(shop.locator("header .sf-brand")).toHaveText(last.brand);
   console.log("PASS restored first theme edits after two switches, retained latest store profile");
   return;
 }
 if(!(await admin.context().cookies()).some(c=>c.name==="commerce_access"))await api("/auth/password",{username:"devbox-admin",password});
 await api("/admin/storefront/themes",manifest);
 const t=await api(templates,{name:manifest.label,kind:"page",key,document});
 const route=templates+"/"+t.id;
 await api(route+"/publish",{revision:t.revision});
 const initial=await api(route);
 const selector=".sf-theme-"+id+" #section-"+id+" ";
 const title=selector+'[data-commerce-field="text1"]',image=selector+'[data-commerce-field="image2"]';
 const visit=async text=>{
   const response=await shop.goto("/pages/"+key);
   assert.equal(response.status(),200);
   await expect(shop.locator(title)).toHaveText(text);
 };
 await visit(original);
 await admin.goto("/admin/theme-content");
 await admin.locator(".sf-builder-toolbar select").selectOption(t.id);
 await button("پیش‌نمایش").click();
 await expect(frame.locator(title)).toHaveText(original);
 await admin.waitForTimeout(700);
 await frame.locator(title).click();
 const field=admin.locator("#"+id+"-text1");
 await expect(field).toBeFocused();
 await field.fill(updated);
 await frame.locator(image).click();
 const input=admin.locator("#"+id+"-image2");
 await expect(input).toBeFocused();
 const buffer=await shop.locator(title).screenshot();
 await input.setInputFiles({name:id+".png",mimeType:"image/png",buffer});
 await expect(button("ذخیره پیش‌نویس")).toBeEnabled();
 await button("ذخیره پیش‌نویس").click();
 await expect(frame.locator(title)).toHaveText(updated,{timeout:15000});
 const draft=await api(route);
 const saved=draft.document.sections.find(s=>s.id===id).settings;
 assert.equal(saved.text1,updated);
 assert.match(saved.image2,/\/media\//);
 await visit(original);
 await button("انتشار").click();
 await admin.getByRole("button",{name:"تأیید انتشار"}).click();
 await expect(admin.locator(".sf-builder-confirm")).toHaveCount(0);
 await visit(updated);
 await expect(shop.locator(image)).toHaveAttribute("src",saved.image2);
 await shop.locator(image).evaluate(img=>img.decode());
 await frame.locator("header .sf-brand").click();
 const dialog=admin.locator(".sf-store-dialog");
 const brand="فروشگاه "+manifest.label;
 await dialog.getByLabel("نام فروشگاه",{exact:true}).fill(brand);
 admin.once("dialog",d=>d.accept());
 await dialog.getByText("ذخیره در همهٔ صفحه‌ها").click();
 await expect(dialog).toHaveCount(0,{timeout:10000});
 await visit(updated);
 await expect(shop.locator("header .sf-brand")).toHaveText(brand);
 await expect(shop.locator("footer .sf-brand")).toHaveText(brand);
 assert.equal((await api("/store-profile")).name,brand);
 await shop.screenshot({path:path.join(root,id+".png"),fullPage:true});
 const published=await api(route);
 const restored=await api(route+"/restore",{revision:published.revision,release_id:initial.published_release_id});
 assert.equal(restored.document.sections.find(s=>s.id===id).settings.text1,original);
 await visit(updated);
 await api(route+"/publish",{revision:restored.revision});
 await visit(original);
 await expect(shop.locator(image)).toHaveAttribute("src",block.settings.image2);
 await expect(shop.locator("header .sf-brand")).toHaveText(brand);
 console.log("PASS",id,"preview, draft, upload, publish, shared profile, restore and republish");
 return {route,key,title,image,updated,src:saved.image2,release:published.published_release_id,brand};
}
try{
 const first=await verify("atelier");
 await verify("appliance");
 const last=await verify("books");
 await verify("atelier",{first,last});
}finally{await browser.close()}
