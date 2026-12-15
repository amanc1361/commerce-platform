import {execFileSync} from "node:child_process";
import {test,expect} from "@playwright/test";

test("custom slider edits the clicked image and keeps links with their slide",async({page,baseURL},info)=>{
 const origin=process.env.ADMIN_STOREFRONT_URL;
 test.skip(!origin,"Requires preview origin");
 const script=execFileSync(process.execPath,["e2e/slider-preview.mjs"],{maxBuffer:4*1024*1024});
 const banner={id:"banner",type:"campaign",settings:{},blocks:[
  {id:"one",image:"/a.svg",title:"اول",text:"",href:"/first"},
  {id:"two",image:"/b.svg",title:"دوم",text:"",href:"/second"}
 ]};
 const template={id:"slides",kind:"home",name:"خانه",revision:1,document:{version:1,theme:"studio",theme_version:"1.0.0",seo:{title:"",description:""},sections:[banner]}};
 await page.context().addCookies([{name:"commerce_access",value:"fixture",url:baseURL!}]);
 await page.route("**/api/v1/admin/**",async route=>{
  const path=new URL(route.request().url()).pathname;
  let data:unknown=[];
  if(path.endsWith("/permissions"))data=["content.read","content.write"];
  if(path.endsWith("/manifest"))data={sections:[{type:"campaign",label:"پیشنهادها",blocks:true,block_images:true,fields:[]}]};
  if(path.endsWith("/templates"))data=[template];
  if(path.endsWith("/slides/preview"))data={token:"fixture"};
  if(path.endsWith("/content/media"))data={url:"/media/new.svg"};
  if(path.endsWith("/slides/content")){
    template.document=route.request().postDataJSON().document;
    template.revision++;
    data=template;
  }
  await route.fulfill({json:{data}});
 });
 await page.route("**/*.svg",route=>route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="120"><rect width="100%" height="100%" fill="teal"/></svg>'}));
 await page.route(origin+"/app.js",route=>route.fulfill({contentType:"application/javascript",body:script}));
 await page.route(origin+"/preview/**",route=>route.fulfill({contentType:"text/html; charset=utf-8",body:
   `<html dir="rtl"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script>window.adminOrigin=${JSON.stringify(new URL(baseURL!).origin)};window.banner=${JSON.stringify(banner)}</script><script src="/app.js"></script></html>`}));
 await page.goto("/admin/theme-content");
 await page.locator(".sf-builder-toolbar").getByRole("button",{name:"پیش‌نمایش",exact:true}).click();
 const frame=page.frameLocator(".sf-builder-canvas iframe");
 if(process.env.SWIPER_KIT){
   await page.getByRole("button",{name:"پیش‌نمایش موبایل",exact:true}).click();
   await expect.poll(()=>frame.locator(".swiper").evaluate(el=>el.ownerDocument.defaultView?.innerWidth)).toBe(390);
   await expect(frame.locator(".swiper-pagination-bullet")).toHaveCount(2);
   await expect(frame.locator(".swiper-button-next")).toBeVisible();
   await frame.locator(".swiper-button-next").click();
   await expect(frame.locator(".swiper-slide-active")).toHaveAttribute("data-commerce-block","two");
 }else await frame.getByText("اسلاید بعدی").click();
 const second=frame.getByAltText("دوم");
 await expect(second).toBeInViewport({ratio:0.9});
 await second.click();
 const rows=page.locator(".sf-builder-blocks > [role=group]");
 const file=rows.nth(1).locator('input[type=file]');
 await expect(file).toBeFocused();
 await file.setInputFiles({name:"photo.png",mimeType:"image/png",buffer:Buffer.from("fixture")});
 await expect(rows.nth(1).locator("img")).toHaveAttribute("src",/new.svg/);
 await rows.nth(1).locator('input[dir=ltr]').fill("/new-sale");
 await rows.nth(1).getByText("بالاتر").click();
 await page.getByText("افزودن اسلاید",{exact:true}).click();
 const save=page.getByRole("button",{name:"ذخیره پیش‌نویس",exact:true});
 await save.click();
 await expect(rows.nth(2).locator('input[type=file]')).toBeFocused();
 expect(template.revision).toBe(1);
 await rows.nth(2).getByText("حذف مورد").click();
 await rows.first().scrollIntoViewIfNeeded();
 await page.screenshot({path:info.outputPath("slider.png")});
 await save.click();
 await expect.poll(()=>template.revision).toBe(2);
 expect(template.document.sections[0].blocks).toEqual([{...banner.blocks[1],image:"/media/new.svg",href:"/new-sale"},banner.blocks[0]]);
});
