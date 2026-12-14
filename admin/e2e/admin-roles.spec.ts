import {test,expect,type Page} from "@playwright/test";

async function setup(page:Page,baseURL:string,permissions:string[]){
 const calls:string[]=[];
 await page.context().addCookies([{name:"commerce_access",value:"fixture",url:baseURL}]);
 await page.route("**/api/v1/admin/**",route=>{
   const path=new URL(route.request().url()).pathname.split("/admin/")[1];
   calls.push(path);
   let data:unknown=[];
   if(path==="permissions")data=permissions;
   if(path==="reviews")data={items:[{id:"1",rating:4,product_name:"کیف",status:"pending",admin_reply:"پاسخ قبلی"}],total:1};
   if(path==="promotions")data=[{id:"1",name:"بهار",code:"SPRING",kind:"percent",value:"20",redemptions:0,starts_at:"2026-01-01",ends_at:"2026-05-01"}];
   if(path==="content/pages")data=[{id:"1",slug:"about",title:"درباره ما",body:"متن",status:"draft"}];
   return route.fulfill({json:{data}});
 });
 return calls;
}
test("فهرست تخفیف بدون کاتالوگ",async({page,baseURL})=>{
 const calls=await setup(page,baseURL!,["promotions.read"]);
 await page.goto("/admin");
 await expect(page).toHaveURL(/admin\/promotions$/);
 await expect(page.getByText("SPRING")).toBeVisible();
 await expect(page.getByText("تخفیف جدید")).toHaveCount(0);
 await expect(page.locator(".promotion-list button")).toHaveCount(0);
 expect(calls).not.toContain("categories");
 expect(calls).not.toContain("analytics");
});
test("بررسی نظر و سابقه ورود با حساب فقط خواندنی",async({page,baseURL})=>{
 await setup(page,baseURL!,["reviews.read","imports.read"]);
 await page.goto("/admin");
 await page.locator(".review-admin-list button").click();
 await expect(page.getByText(/پاسخ قبلی/)).toBeVisible();
 await expect(page.locator(".review-admin-actions button")).toHaveCount(0);
 await page.goto("/admin/imports");
 await expect(page.getByText("سابقه ورود اطلاعات")).toBeVisible();
 await expect(page.locator("input[type=file]")).toHaveCount(0);
});
test("صفحه محتوا بدون درخواست‌های نامرتبط",async({page,baseURL})=>{
 const calls=await setup(page,baseURL!,["content.read"]);
 await page.goto("/admin/content?area=pages");
 await page.locator(".content-records article button").first().click();
 await expect(page.getByLabel("عنوان صفحه",{exact:true})).toBeDisabled();
 await expect(page.locator(".content-records .icon-danger")).toHaveCount(0);
 expect(calls).not.toContain("content/collections");
 expect(calls).not.toContain("content/redirects");
 await page.getByText("مجموعه‌های محصول",{exact:true}).first().click();
 await expect(page.getByText(/انتخاب کالا به دسترسی/)).toBeVisible();
 expect(calls).not.toContain("products");
});
test("ورود مدیر محتوا و حفظ فرم در خروج از منو",async({page,baseURL},info)=>{
 await setup(page,baseURL!,["content.read","content.write"]);
 await page.goto("/admin");
 await expect(page).toHaveURL(/admin\/theme-content$/);
 await page.getByRole("navigation",{name:"ویرایش فروشگاه"}).getByText("صفحات ثابت").click();
 const title=page.getByLabel("عنوان صفحه",{exact:true});
 await title.fill("راهنمای خرید");
 const open=page.getByRole("button",{name:"باز کردن فهرست مدیریت"});
 if(await open.isVisible())await open.click();
 const link=page.locator('#admin-sidebar a[href="/admin/history"]');
 page.once("dialog",d=>d.dismiss());
 await link.click();
 await expect(title).toHaveValue("راهنمای خرید");
 await page.screenshot({path:info.outputPath("role.png")});
 page.once("dialog",d=>d.accept());
 await link.click();
 await expect(page).toHaveURL(/admin\/history$/);
});
test("حفظ مقصد مجاز هنگام ورود مجدد",async({request})=>{
 const response=await request.get("/admin/content?area=pages&entry=help&next=invalid",{maxRedirects:0});
 expect(response.status()).toBe(307);
 const login=new URL(response.headers().location,response.url());
 expect(login.pathname).toBe("/admin-login");
 expect(login.searchParams.get("return")).toBe("/admin/content?area=pages&entry=help");
});

test("جزئیات محصول فقط خواندنی از فهرست و لینک مستقیم",async({page,baseURL},info)=>{
  const calls=await setup(page,baseURL!,["catalog.read"]);
  const item={id:"v",product_id:"p",name:"چای بهاره",sku:"T-25",title:"بسته کوچک",price_rial:12345,on_hand:6,reserved:2,is_active:true,state:"active"};
  const mutations:string[]=[];
  page.on("request",r=>{
    if(r.url().includes("/api/v1/admin/")&&r.method()!=="GET")mutations.push(r.url());
  });
  await page.route("**/api/v1/admin/products?*",route=>route.fulfill({json:{data:[item]}}));
  await page.route("**/api/v1/admin/products/p",route=>route.fulfill({json:{data:{
    id:"p",name:item.name,state:"active",model:"T25",short_description:"چای سیاه ایرانی",media:[],
    variants:[item,{...item,id:"v2",sku:"T-50",title:"بسته بزرگ",weighted:true}]
  }}}));
  await page.goto("/admin/products");
  const row=page.locator("tbody tr").filter({hasText:item.sku});
  await expect(row.getByText("۱٬۲۳۴٫۵")).toBeVisible();
  await expect(row.locator("input")).toHaveCount(0);
  await row.getByRole("button",{name:"مشاهده جزئیات"}).click();
  const overview=page.getByRole("region",{name:"مشاهده محصول"});
  await expect(overview.getByText(item.name)).toBeVisible();
  await expect(overview.getByText("رزرو ۲ · قابل فروش ۴")).toHaveCount(2);
  await expect(overview.locator("input,textarea,form,select")).toHaveCount(0);
  await overview.getByRole("button",{name:"بازگشت به محصولات"}).click();
  await expect(row).toBeVisible();
  await page.goto("/admin/products?area=media&entry=p");
  await expect(overview.getByText("فقط مشاهده")).toBeVisible();
  await expect(overview.getByText("بسته بزرگ")).toBeVisible();
  await expect(page.locator("#admin-product-info,#variant-matrix")).toHaveCount(0);
  await expect(overview.getByRole("link",{name:"مشاهده وزن مخزن"})).toHaveAttribute("href",/variant=v2/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath("overview.png")});
  expect(calls).not.toContain("attributes");
  expect(mutations).toEqual([]);
});
