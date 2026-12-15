import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {test,expect} from "@playwright/test";

// CARD_OUTPUT is the output of scripts/test-studio-cards.mjs, never a designer's raw input.
test("edit and reopen the nested card imported through Studio",async({page,baseURL})=>{
 const origin=process.env.ADMIN_STOREFRONT_URL;
 const cards=process.env.CARD_OUTPUT;
 test.skip(!origin||!cards,"Requires the Studio card fixture and preview origin");
 const script=execFileSync(process.execPath,["e2e/slider-preview.mjs",cards!],{maxBuffer:4*1024*1024});
 const {manifest,section}=JSON.parse(readFileSync(join(cards!,"section.json"),"utf8"));
 const template={id:"cards",kind:"home",name:"خانه",revision:1,document:{version:1,theme:manifest.id,theme_version:manifest.version,seo:{title:"",description:""},sections:[section]}};
 await page.context().addCookies([{name:"commerce_access",value:"fixture",url:baseURL!}]);
 await page.route("**/api/v1/admin/**",async route=>{
  const path=new URL(route.request().url()).pathname;
  let data:unknown=[];
  if(path.endsWith("/permissions"))data=["content.read","content.write"];
  if(path.endsWith("/manifest"))data=manifest;
  if(path.endsWith("/templates"))data=[template];
  if(path.endsWith("/cards/preview"))data={token:"fixture"};
  if(path.endsWith("/content/media"))data={url:"/media/edited.png"};
  if(path.endsWith("/cards/content")){
    template.document=route.request().postDataJSON().document;
    template.revision++;
    data=template;
  }
  await route.fulfill({json:{data}});
 });
 await page.route("**/*.png",route=>route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="70"><rect width="100%" height="100%" fill="teal"/></svg>'}));
 await page.route(origin+"/app.js",route=>route.fulfill({contentType:"application/javascript",body:script}));
 await page.route(origin+"/preview/**",route=>route.fulfill({contentType:"text/html; charset=utf-8",body:
   `<html dir="rtl"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script>window.adminOrigin=${JSON.stringify(new URL(baseURL!).origin)};window.banner=${JSON.stringify(template.document.sections[0]).replaceAll("<","\\u003c")}</script><script src="/app.js"></script></html>`}));
 const open=async()=>{
   await page.goto("/admin/theme-content");
   await page.locator(".sf-builder-toolbar").getByRole("button",{name:"پیش‌نمایش",exact:true}).click();
 };
 await open();
 const frame=page.frameLocator(".sf-builder-canvas iframe");
 const title=frame.locator("h2").last(),photo=frame.locator("img").last();
 await expect(title).toHaveText("زمستان");
 const titleKey=await title.getAttribute("data-commerce-field");
 const imageKey=await photo.getAttribute("data-commerce-field");
 expect(titleKey&&imageKey).toBeTruthy();
 await photo.click();
 const upload=page.locator("#"+section.id+"-"+imageKey);
 await expect(upload).toBeFocused();
 await upload.setInputFiles({name:"photo.png",mimeType:"image/png",buffer:Buffer.from("fixture")});
 await expect(page.locator('.sf-content-image-preview img[src$="edited.png"]')).toHaveCount(1);
 const save=page.getByRole("button",{name:"ذخیره پیش‌نویس",exact:true});
 await save.click();
 await expect.poll(()=>template.revision).toBe(2);
 await open();
 await expect(photo).toHaveAttribute("src","/media/edited.png");
 await title.click();
 const input=page.locator("#"+section.id+"-"+titleKey);
 await expect(input).toBeFocused();
 await input.fill("عنوان تازه");
 await save.click();
 await expect.poll(()=>template.revision).toBe(3);
 expect(template.document.sections[0].settings).toEqual({...section.settings,[titleKey!]:"عنوان تازه",[imageKey!]:"/media/edited.png"});
 await open();
 await expect(title).toHaveText("عنوان تازه");
 await expect(frame.locator("h2").first()).toHaveText("بهار");
 await expect(photo).toHaveAttribute("src","/media/edited.png");
});
