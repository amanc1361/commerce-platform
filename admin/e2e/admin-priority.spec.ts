import {expect,test,type Page} from "@playwright/test";

const profile={revision:7,name:"فروشگاه آزمایشی",logo_url:"",favicon_url:"",phone:"",email:"",address:"",social_url:"",seo_title:"",seo_description:"",menu_links:[]};
async function setup(page:Page,baseURL:string){
  await page.context().addCookies([{name:"commerce_access",value:"fixture",url:baseURL}]);
  const writes:{path:string;body:Record<string,unknown>}[]=[];
  let methods:Record<string,unknown>[]=[];
  await page.route("**/api/v1/**",route=>{
    const request=route.request(),path=new URL(request.url()).pathname.replace("/api/v1/","");
    if(request.method()==="PUT"||request.method()==="POST"){
      const body=request.postDataJSON();writes.push({path,body});
      if(path==="admin/store-profile")return route.fulfill({status:409,json:{error:{message:"این اطلاعات در جای دیگری تغییر کرده است. تغییرات فرم شما حفظ شده؛ پیش از ذخیره، نسخهٔ تازه را بررسی کنید."}}});
      if(path==="admin/shipping-methods"){methods=[body];return route.fulfill({json:{data:body}})}
    }
    const data=path==="admin/permissions"?["settings.read","settings.write"]:
      path==="store-profile"?profile:path==="me"?{id:"priority-editor"}:
      path==="admin/shipping-methods"?methods:[];
    return route.fulfill({json:{data}});
  });
  return writes;
}

test("پس‌کرایه هزینهٔ آنلاین و آستانه رایگان ندارد",async({page,baseURL},info)=>{
  const writes=await setup(page,baseURL!);
  await page.goto("/admin/store?area=shipping");
  await page.getByLabel("نام روش ارسال").fill("پست پس‌کرایه");
  await page.getByLabel(/پس‌کرایه؛ مشتری/).check();
  await expect(page.getByLabel("هزینه ثابت (تومان)")).toBeDisabled();
  await expect(page.getByLabel("حداقل خرید برای ارسال رایگان (تومان)")).toBeDisabled();
  await page.getByRole("button",{name:"ذخیره روش ارسال",exact:true}).click();
  await expect.poll(()=>writes.length).toBe(1);
  expect(writes[0].body).toMatchObject({pay_on_delivery:true,base_price_rial:0,free_from_subtotal_rial:null});
  await expect(page.getByText("پس‌کرایه؛ پرداخت هنگام تحویل",{exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath("shipping.png"),fullPage:true});
});

test("تعارض ذخیرهٔ فروشگاه نسخه و متن فرم را حفظ می‌کند",async({page,baseURL},info)=>{
  const writes=await setup(page,baseURL!);
  await page.goto("/admin/store");
  const name=page.getByLabel("نام فروشگاه",{exact:true});
  await name.fill("نام ویرایش‌شده من");
  await page.getByRole("button",{name:"ذخیره شناسنامه",exact:true}).click();
  await expect.poll(()=>writes.length).toBe(1);
  expect(writes[0].body.revision).toBe(7);
  await expect(page.getByText(/این اطلاعات در جای دیگری تغییر کرده است/)).toBeVisible();
  await expect(name).toHaveValue("نام ویرایش‌شده من");
  await page.screenshot({path:info.outputPath("conflict.png"),fullPage:true});
});

test("بازیابی فرم پس از بازخوانی هیچ عملیات سروری ثبت نمی‌کند",async({page,baseURL})=>{
  const writes=await setup(page,baseURL!);
  await page.goto("/admin/store");
  await page.getByLabel("نام فروشگاه",{exact:true}).fill("فرم بازیابی‌شدنی");
  await expect(page.getByText("پیش‌نویس در همین مرورگر تا ۲۴ ساعت از آخرین تغییر قابل بازیابی است.",{exact:true})).toBeVisible();
  page.once("dialog",dialog=>dialog.accept());
  await page.reload();
  await expect(page.getByRole("button",{name:"بازیابی پیش‌نویس",exact:true})).toBeVisible();
  await expect(page.getByLabel("نام فروشگاه",{exact:true})).toHaveValue(profile.name);
  await page.getByRole("button",{name:"بازیابی پیش‌نویس",exact:true}).click();
  await expect(page.getByLabel("نام فروشگاه",{exact:true})).toHaveValue("فرم بازیابی‌شدنی");
  expect(writes).toHaveLength(0);
});

test("فرم حساب قبلی در حساب جدید پیشنهاد نمی‌شود",async({page,baseURL})=>{
  const writes=await setup(page,baseURL!);
  await page.goto("/admin/store");
  await page.getByLabel("نام فروشگاه",{exact:true}).fill("فرم خصوصی حساب اول");
  await expect(page.getByText("پیش‌نویس در همین مرورگر تا ۲۴ ساعت از آخرین تغییر قابل بازیابی است.",{exact:true})).toBeVisible();
  await page.route("**/api/v1/me",route=>route.fulfill({json:{data:{id:"second-editor"}}}));
  page.once("dialog",dialog=>dialog.accept());
  await page.reload();
  await expect(page.getByLabel("نام فروشگاه",{exact:true})).toHaveValue(profile.name);
  await expect(page.getByRole("button",{name:"بازیابی پیش‌نویس",exact:true})).toHaveCount(0);
  expect(writes).toHaveLength(0);
});

test("دو تب پیش‌نویس همدیگر را بازنویسی نمی‌کنند",async({page,baseURL,context})=>{
  const writes=await setup(page,baseURL!);
  const other=await context.newPage();
  const otherWrites=await setup(other,baseURL!);
  await page.goto("/admin/store");await other.goto("/admin/store");
  await expect(other.getByLabel("نام فروشگاه",{exact:true})).toHaveValue(profile.name);
  await page.getByLabel("نام فروشگاه",{exact:true}).fill("فرم تب اول");
  await expect(page.getByText("پیش‌نویس در همین مرورگر تا ۲۴ ساعت از آخرین تغییر قابل بازیابی است.",{exact:true})).toBeVisible();
  await other.getByLabel("نام فروشگاه",{exact:true}).fill("فرم تب دوم");
  await expect(other.getByText("این پیش‌نویس در پنجره دیگری تغییر کرده است. برای دریافت نسخه تازه، صفحه را دوباره باز کنید.",{exact:true})).toBeVisible();
  expect(writes).toHaveLength(0);expect(otherWrites).toHaveLength(0);
});

test("ورود جدول رنگ و سایز و عکس مدل را تا ثبت نهایی حفظ می‌کند",async({page,baseURL},info)=>{
  await page.context().addCookies([{name:"commerce_access",value:"fixture",url:baseURL!}]);
  const payloads:Record<string,any>[]=[];
  let jobs:Record<string,unknown>[]=[];let uploads=0;
  await page.route("**/api/v1/**",route=>{
    const request=route.request(),path=new URL(request.url()).pathname.replace("/api/v1/","");
    if(path==="admin/imports/media"){
      uploads++;return route.fulfill({json:{data:{key:"2026/12/"+String(uploads).repeat(32)+".png",mime_type:"image/png"}}});
    }
    if(path==="admin/imports"&&request.method()==="POST"){
      const body=request.postDataBuffer()!.toString();
      const match=body.match(/\r\n\r\n(\{"schema_version":2[^\r\n]*\})\r\n/);
      expect(match).toBeTruthy();payloads.push(JSON.parse(match![1]));
      const dry=payloads.length===1;
      const job={id:String(payloads.length),status:"completed",dry_run:dry,source:"catalog_sheet",format:"json",created_at:"2026-12-16",report:{}};
      jobs=[job];return route.fulfill({json:{data:job}});
    }
    return route.fulfill({json:{data:path==="admin/permissions"?["imports.read","imports.write"]:path==="me"?{id:"import-editor"}:path==="admin/imports"?jobs:[]}});
  });
  await page.goto("/admin/imports");
  const sheet=page.locator(".catalog-sheet");
  await sheet.getByLabel("جدول محصولات",{exact:true}).fill("نام محصول\tکد کالا\tقیمت\tموجودی\tکد گروه\tنام مدل\tرنگ\tسایز\nکفش\tRED\t۲۵۰۰٫۱\t۲\tSHOE\tقرمز\tقرمز\tS\nکفش\tBLUE\t۳۰۰۰\t۳\tSHOE\tآبی\tآبی\tM");
  await sheet.getByLabel(/تصاویر ردیف‌ها/).setInputFiles(["RED","BLUE"].map(name=>({name:name+".png",mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jA3sAAAAASUVORK5CYII=","base64")})));
  await sheet.getByRole("button",{name:/بررسی بدون ذخیره/}).click();
  await expect.poll(()=>payloads.length).toBe(1);
  expect(payloads[0].products[0].variants[0]).toMatchObject({color:"قرمز",size:"S",price_rial:25001});
  expect(payloads[0].products[0].media).toHaveLength(3);
  await page.screenshot({path:info.outputPath("sheet.png"),fullPage:true});
  await sheet.getByRole("button",{name:/ثبت پیش‌نویس/}).click();
  await expect.poll(()=>payloads.length).toBe(2);
  expect(payloads[1]).toEqual(payloads[0]);expect(uploads).toBe(2);
});

test("ذخیره بخش مستقل نسخهٔ فرم‌های باز محصول و سئو را تازه نمی‌کند",async({page,baseURL})=>{
  await page.context().addCookies([{name:"commerce_access",value:"fixture",url:baseURL!}]);
  let version=7;const versions:{path:string;revision:number}[]=[];
  await page.route("**/api/v1/**",route=>{
    const request=route.request(),path=new URL(request.url()).pathname.replace("/api/v1/","");
    if(path==="admin/products/p/service-info"&&request.method()==="PUT"){
      version=8;return route.fulfill({json:{data:{ok:true}}});
    }
    if((path==="admin/products/p"&&request.method()==="PATCH")||path==="admin/products/p/seo"){
      versions.push({path,revision:request.postDataJSON().revision});
      return route.fulfill({status:409,json:{error:{message:"نسخهٔ فرم قدیمی است؛ تغییرات حفظ شدند."}}});
    }
    const product={revision:version,id:"p",kind:"physical",slug:"product",name:"محصول نمونه",model:"",brand_id:"",primary_category_id:"",short_description:"معرفی",description:"توضیح",state:"draft",category_ids:[],variants:[],media:[],attributes:[],service_info:{},seo:{revision:version,title:version===7?"عنوان اولیه":"تغییر مدیر دیگر",description:"",canonical_url:"",robots:"",og_image_url:""}};
    return route.fulfill({json:{data:path==="admin/permissions"?["catalog.read","catalog.write"]:path==="me"?{id:"catalog-editor"}:path==="admin/products/p"?product:path==="admin/products/p/specialization"?{kind:"physical",config:{},files:[],revision:"2026-12-16T00:00:00Z"}:[]}});
  });
  await page.goto("/admin/products?entry=p");
  await page.getByLabel("نام محصول",{exact:true}).fill("نام فرم من");
  const title=page.locator('#admin-product-seo input[name="title"]');
  await title.fill("عنوان فرم من");
  await page.getByLabel("شرکت گارانتی",{exact:true}).fill("گارانتی نمونه");
  await page.getByRole("button",{name:"ذخیره اطلاعات خدمات محصول",exact:true}).click();
  await expect(page.getByText("اطلاعات گارانتی و نصب ذخیره شد.",{exact:true})).toBeVisible();
  await page.locator('.product-save-bar button[form="admin-product-info"]').click();
  await page.getByRole("button",{name:"ذخیره تنظیمات سئو",exact:true}).click();
  await expect.poll(()=>versions.length).toBe(2);
  expect(versions.map(row=>row.revision)).toEqual([7,7]);
  await expect(title).toHaveValue("عنوان فرم من");
  await expect(page.getByLabel("نام محصول",{exact:true})).toHaveValue("نام فرم من");
});
