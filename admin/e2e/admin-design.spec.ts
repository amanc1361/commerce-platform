import { expect, test, type Page } from "@playwright/test";

const product = { id: "v1", product_id: "p1", name: "جاروبرقی نمونه", sku: "DY-V15-001", state: "active", is_active: true, price_rial: 1250000, on_hand: 4, reserved: 1 };
function draft(id:string,name:string){
  return {id,name,state:"draft",slug:"shoe",model:"",brand_id:"",primary_category_id:"",description:"",short_description:"",
    media:[],variants:[],category_ids:[],attributes:[],seo:{title:"",description:"",robots:"",canonical_url:"",og_image_url:""},service_info:{}};
}
const category = { id: "c1", name: "جاروبرقی", slug: "vacuum", image_url: "", product_count: 1, parent_id: "" };
const summary = {
  period_days: 30, summary: { orders: 0, units: 0, revenue_rial: 0, average_order_rial: null },
  daily: [], order_statuses: [], top_products: [],
  operations: { failed_outbox: 0, pending_outbox: 0, stale_payments: 0, audit_last_24_hours: 0 },
};
type Slide = { id: string; title: string; desktop_image_url: string; image_alt: string; is_active: boolean; position: number; category_ids: string[] };
const thumb = "/assets/home-masthead-warm.webp";

async function fixture(page: Page, baseURL: string | undefined) {
  const slides: Array<Slide & Record<string, unknown>> = [{
    id: "s1", title: "اسلاید اولیه", desktop_image_url: thumb, image_alt: "تصویر نمونه", is_active: true,
    position: 2, category_ids: ["c1"], eyebrow: "", description: "", mobile_image_url: "",
    cta_label: "", cta_href: "", starts_at: null, ends_at: null, categories: [],
  }];
  const writes: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
  await page.context().addCookies([{ name: "commerce_access", value: "fixture", url: baseURL }]);
  await page.route("**/api/v1/me",route=>route.fulfill({json:{data:{id:"seller"}}}));
  await page.route("**/api/v1/admin/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1/admin", "");
    const method = request.method();
    const body = method !== "GET" && method !== "DELETE" && path !== "/content/media" ? request.postDataJSON() : {};
    if (method !== "GET") writes.push({ method, path, body });
    let data: unknown = [];
    if (path === "/permissions") data = ["catalog.read", "catalog.write", "content.read", "content.write", "analytics.read", "orders.read", "customers.read", "imports.read", "imports.write"];
    if (path === "/analytics") data = summary;
    if (path === "/storefront/manifest") data = {sections:[],manifests:[]};
    if (path === "/categories") data = [category];
    if (path === "/attributes") data = [{id:"color",name:"رنگ",is_variant_axis:true,options:[{id:"red",label:"قرمز",value:"red"},{id:"blue",label:"آبی",value:"blue"}]}];
    if (path === "/products") {
      data = method === "POST" ? { id: "p2" } :
        url.searchParams.get("q") === "DY-V15" ? [product] : url.searchParams.get("state")==="draft" ? [{...product,id:"v2",sku:"SKU-2",state:"draft"}] :
        url.searchParams.get("offset") === "50" ? [{ ...product, name: "کالای صفحه دوم" }] :
        Array.from({ length: 51 }, (_, index) => index === 0 ? product : { ...product, id: `v${index + 1}`, name: `محصول ${index}`, sku: `SKU-${index}`, state: "draft" });
    }
    if (path === "/variants/v1/quick") data = {...product,...body};
    if (path === "/products/p1") data = { variants: [{ ...product, title: "پیش‌فرض", options: {} }] };
    if (path === "/content/media") data = { url: thumb };
    if (path === "/content/hero-slides" && method === "POST") slides.push({ ...body, id: "s2" } as Slide);
    if (path === "/content/hero-slides/s1" && method === "PUT") slides[0] = { ...body, id: "s1" } as Slide;
    if (path === "/content/hero-slides/s1" && method === "DELETE") slides.splice(0, 1);
    if (path === "/content/hero-slides") data = slides;
    await route.fulfill({ json: { data } });
  });
  return writes;
}

async function verifyViewport(page: Page) {
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}


test("جست‌وجو، فیلتر، صفحه‌بندی و ذخیره قیمت خام", async ({ page, baseURL }) => {
  const writes = await fixture(page, baseURL);
  await page.goto("/admin/products");
  const search = page.getByRole("textbox", { name: "جست‌وجوی نام، مدل، SKU یا بارکد" });
  await search.fill("DY-V15");
  const row = page.getByRole("row").filter({ hasText: "DY-V15-001" });
  await expect(row).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(row.getByRole("textbox", { name: "قیمت به تومان" })).toHaveValue("۱۲۵٬۰۰۰");
  await row.getByRole("textbox", { name: "قیمت به تومان" }).fill("۲۳۰٬۰۰۰");
  await row.getByRole("button", { name: "ذخیره سریع" }).click();
  await expect.poll(() => writes.find(item => item.path === "/variants/v1/quick")?.body.price_rial).toBe(2300000);
  await search.fill("");
  await page.getByRole("combobox", { name: "فیلتر وضعیت" }).selectOption("draft");
  await expect(row).toHaveCount(0);
  await page.getByRole("combobox", { name: "فیلتر وضعیت" }).selectOption("all");
  await page.getByRole("button", { name: "صفحه بعد" }).click();
  await expect(page.getByText("کالای صفحه دوم")).toBeVisible();
});

test("ثبت پیش‌نویس و عملیات اسلاید با API نمونه", async ({ page, baseURL }) => {
  const writes = await fixture(page, baseURL);
  await page.goto("/admin/products");
  await page.getByRole("button", { name: "محصول جدید", exact: true }).click();
  await page.locator('#product-create-form input[name="name"]').fill("جاروبرقی نمونه");
  await page.getByRole("button", { name: "ذخیره", exact: true }).click();
  await expect.poll(() => writes.find(item => item.path === "/products" && item.method === "POST")?.body)
    .toMatchObject({ state: "draft", price_rial: 0, sku: expect.stringMatching(/^DY-/) });
  await page.goto("/admin/content");
  const slide = page.locator(".hero-admin-list article").filter({ hasText: "اسلاید اولیه" });
  await slide.getByRole("button", { name: "ویرایش" }).click();
  await page.getByLabel("عنوان اصلی").fill("اسلاید ویرایش‌شده");
  await page.getByRole("button", { name: "انتشار بنر" }).click();
  await expect(page.locator(".hero-admin-list").getByText("اسلاید ویرایش‌شده")).toBeVisible();
  await page.getByRole("button", { name: "اسلاید جدید", exact: true }).click();
  await page.getByLabel("عنوان اصلی").fill("اسلاید تازه");
  await page.getByLabel("توضیح تصویر").fill("تصویر نمونه");
  await page.locator('.hero-admin input[type="file"]').first().setInputFiles({ name: "sample.png", mimeType: "image/png", buffer: Buffer.from("fixture") });
  await page.locator(".hero-category-picker").getByRole("checkbox").first().check();
  await page.getByRole("button", { name: "انتشار بنر" }).click();
  await expect(page.locator(".hero-admin-list").getByText("اسلاید تازه")).toBeVisible();
  page.once("dialog", dialog => void dialog.accept());
  await page.locator(".hero-admin-list article").filter({ hasText: "اسلاید ویرایش‌شده" }).getByRole("button", { name: "حذف" }).click();
  await expect(page.locator(".hero-admin-list").getByText("اسلاید ویرایش‌شده")).toHaveCount(0);
});

test("قیمت محصول جدید به تومان و ذخیره به ریال", async ({page, baseURL}, info) => {
  const writes = await fixture(page, baseURL);
  await page.goto("/admin/products");
  await page.getByRole("button", {name:"محصول جدید",exact:true}).click();
  await page.locator('#product-create-form input[name="name"]').fill("کفش ورزشی");
  await page.route("**/api/v1/admin/products/p2",route=>route.fulfill({json:{data:draft("p2","کفش ورزشی")}}));
  const price = page.getByLabel("قیمت فروش به تومان");
  await price.fill("۱۲۳٬۴۵۶");
  await price.blur();
  await expect(page.getByText("معادل ۱٬۲۳۴٬۵۶۰ ریال")).toBeVisible();
  await page.screenshot({path:info.outputPath("create.png"),fullPage:true});
  await page.getByRole("button", {name:"ذخیره",exact:true}).click();
  await expect.poll(()=>writes.find(item=>item.path==="/products" && item.method==="POST")?.body.price_rial).toBe(1234560);
  await expect(page.getByRole("heading",{name:"کفش ورزشی",exact:true})).toBeVisible();
});

test("قیمت مشترک فقط برای مدل‌های انتخاب شده", async ({page, baseURL}) => {
  await fixture(page, baseURL);
  await page.goto("/admin/products");
  await page.getByRole("button", {name:"محصول جدید",exact:true}).click();
  await page.getByLabel("این محصول چند رنگ، سایز یا مدل دارد").check();
  await expect(page.getByLabel("قیمت فروش به تومان")).toBeHidden();
  const matrix = page.locator("#variant-matrix");
  await matrix.getByText("افزودن نوع تنوع", {exact:false}).click();
  await matrix.getByRole("button",{name:"رنگ",exact:true}).click();
  for (const color of ["قرمز","آبی"]) {
    await matrix.getByPlaceholder("مثلاً مشکی یا ۲۵۶ گیگ").fill(color);
    await matrix.getByRole("button",{name:color,exact:true}).click();
  }
  await matrix.getByRole("checkbox",{name:"آبی"}).uncheck();
  await matrix.getByLabel("قیمت مشترک (تومان)").fill("۲۵۰٬۰۰۰");
  await matrix.getByLabel("موجودی هر مدل").fill("۵");
  await matrix.getByRole("button",{name:/اعمال روی/}).click();
  await expect(matrix.getByLabel("قیمت قرمز")).toHaveValue("250000");
  await expect(matrix.getByLabel("قیمت آبی")).toHaveValue("");
  const rows = JSON.parse(await matrix.locator('[name="variant_rows"]').inputValue());
  expect(rows).toMatchObject([{title:"قرمز",price_rial:2500000,on_hand:5}]);
});

test("ورود جدول اکسل فقط پس از بررسی همان داده", async ({page,baseURL},info)=>{
  await fixture(page,baseURL);
  const uploads:string[]=[];
  const jobs:object[]=[];
  await page.route("**/api/v1/admin/imports**",async route=>{
    const request=route.request();
    if(request.method()==="POST"){
      uploads.push(request.postDataBuffer()!.toString());
      jobs.unshift({id:String(uploads.length),dry_run:/name="dry_run"\s+true/.test(uploads[uploads.length-1]),status:"completed",format:"json",original_name:"products.json",report:{counts:{},issues:[]}});
    }
    await route.fulfill({json:{data:request.method()==="POST"?jobs[0]:jobs}});
  });
  await page.goto("/admin/imports");
  const input=page.getByLabel("جدول محصولات");
  const sheet="قیمت\tموجودی\tنام کالا\tکد کالا\n۱۲٬۳۴۵\t۳\tکفش\tA-10";
  await input.fill(sheet+"\n۱\t۱\tکیف\ta-10");
  await expect(page.getByText(/کد کالا تکراری/)).toBeVisible();
  await page.locator('input[accept=".xlsx"]').setInputFiles("e2e/fixtures/products.xlsx");
  const title=page.locator(".sheet-columns select").first();
  await title.selectOption("0");
  await expect(page.locator(".sheet-preview")).toContainText("0012");
  await page.getByText("بررسی بدون ذخیره",{exact:true}).click();
  const confirm=page.getByText("تأیید و ثبت پیش‌نویس‌ها",{exact:true});
  await expect(confirm).toBeVisible();
  expect(uploads[0]).toContain('"price_rial":123450');
  await page.screenshot({path:info.outputPath("sheet.png"),fullPage:true});
  await title.selectOption("4");
  await expect(confirm).toHaveCount(0);
  await input.fill(sheet);
  await page.getByText("بررسی بدون ذخیره",{exact:true}).click();
  await confirm.click();
  await expect(page.getByText("پیش‌نویس‌ها ثبت شدند.")).toBeVisible();
  expect(uploads[2]).toContain('"create_only":true');
  expect(uploads[2]).toMatch(/name="dry_run"\s+false/);
});

test("یک مسیر برای ویرایش فروشگاه، اسلاید و لوگو",async({page,baseURL},info)=>{
  await fixture(page,baseURL);
  await page.route("**/api/v1/admin/permissions",route=>route.fulfill({json:{data:["content.read","content.write","settings.read","settings.write"]}}));
  await page.route("**/api/v1/store-profile",route=>route.fulfill({json:{data:{name:"نمونه",logo_url:"/assets/commerce-mark.svg",menu_links:[],footer_links:[]}}}));
  for(const path of ["categories","hero-slides","storefront-palette"])await page.route("**/api/v1/"+path,route=>route.fulfill({json:{data:[]}}));
  await page.goto("/admin/theme-content");
  const sidebar=page.locator("#admin-sidebar");
  await expect(sidebar.locator('a[href="/admin/theme-content"]')).toHaveCount(1);
  await expect(sidebar.locator('a[href="/admin/content"]')).toHaveCount(0);
  const nav=page.getByRole("navigation",{name:"ویرایش فروشگاه"});
  await nav.getByText("صفحات ثابت").click();
  await page.getByLabel("عنوان صفحه",{exact:true}).fill("درباره ما");
  await expect(page.locator(".slug-field input")).toHaveValue("درباره-ما");
  await page.getByLabel("عنوان صفحه",{exact:true}).clear();
  await nav.getByText("اسلایدهای مستقل").click();
  await expect(page.getByRole("button",{name:"اسلاید جدید"})).toBeVisible();
  await expect(sidebar.locator('a[aria-current="page"]')).toHaveText("ویرایش فروشگاه");
  await verifyViewport(page);
  await nav.getByText("لوگو و اینماد").click();
  await expect(page.getByText("لوگوی مشترک هدر و فوتر",{exact:true})).toBeVisible();
  await expect(page.getByText("آیکون زبانه مرورگر",{exact:true})).toBeVisible();
  await expect(page.getByText("نشانی لوگوی مشترک هدر و فوتر",{exact:true})).toBeHidden();
  await expect(page.getByText("پس‌زمینهٔ گالری پیش‌فرض")).toBeHidden();
  await page.getByText("تصاویر گالری و راهنمای خرید در قالب‌های سازگار").click();
  await expect(page.getByText("پس‌زمینهٔ گالری پیش‌فرض")).toBeVisible();
  await verifyViewport(page);
  await page.screenshot({path:info.outputPath("logo.png"),fullPage:true});
  await expect(sidebar.locator('a[aria-current="page"]')).toHaveText("ویرایش فروشگاه");
  await expect(page.getByText("روش‌های ارسال",{exact:true})).toHaveCount(0);
  await nav.getByText("منو و تماس").click();
  await expect(page.getByText("پیوندهای منو",{exact:true})).toBeVisible();
  await expect(page.getByLabel("تلفن همراه",{exact:true})).toBeHidden();
  await page.getByText("شماره یا نشانی متفاوت برای پایین سایت").click();
  await expect(page.getByLabel("تلفن همراه",{exact:true})).toBeVisible();
  await expect(page.getByLabel("متن اطلاعیه")).toHaveCount(0);
  await nav.getByText("اطلاعیه",{exact:true}).click();
  await expect(page.getByText("پیوندهای منو",{exact:true})).toHaveCount(0);
  await page.getByLabel("متن اطلاعیه").fill("ارسال امروز");
  page.once("dialog",dialog=>dialog.dismiss());
  await nav.getByText("تصاویر و متن قالب").click();
  await expect(page.getByLabel("متن اطلاعیه")).toHaveValue("ارسال امروز");
  await verifyViewport(page);
});

test("قالب بدون اسلاید و مجموعه، دسترسی به داده قبلی را حفظ می‌کند",async({page,baseURL},info)=>{
  await fixture(page,baseURL);
  await page.route("**/commerce-editor.json",route=>route.fulfill({json:{version:1,features:{showcase:false,rows:false,menu:true}}}));
  await page.goto("/admin/theme-content");
  const nav=page.getByRole("navigation",{name:"ویرایش فروشگاه"});
  await expect(nav.getByText("بخش‌های غیرفعال در قالب فعلی")).toBeVisible();
  await expect(nav.getByText("اسلایدهای مستقل")).toBeHidden();
  await expect(nav.getByText("مجموعه‌های محصول")).toBeHidden();
  await expect(nav.getByText("منو و تماس")).toHaveCount(0);
  await page.screenshot({path:info.outputPath("features.png"),fullPage:true});
  await nav.locator("summary").click();
  await nav.getByText("اسلایدهای مستقل").click();
  await expect(page.getByText(/قالب فعلی این بخش را نمایش/)).toBeVisible();
  await expect(page.getByRole("button",{name:"اسلاید جدید"})).toBeVisible();
  await verifyViewport(page);
});

test("ویژگی‌های دسته در ثبت محصول",async({page,baseURL},info)=>{
  const writes=await fixture(page,baseURL);
  const defs=[{id:"capacity",name:"ظرفیت",unit:"لیتر",data_type:"number"},{id:"motor",name:"نوع موتور",data_type:"option",options:[{id:"inverter",label:"اینورتر"}]},{id:"battery",name:"باتری",data_type:"boolean"}];
  await page.route("**/admin/attributes",route=>route.fulfill({json:{data:defs}}));
  await page.route("**/categories/c1/attributes",route=>route.fulfill({json:{data:defs.map(d=>({attribute_id:d.id,selected:true,required:true}))}}));
  await page.goto("/admin/products");
  await page.getByRole("button",{name:"محصول جدید",exact:true}).click();
  const form=page.locator("#product-create-form");
  await form.locator('[name="name"]').fill("جاروبرقی");
  await form.locator('[name="category_id"]').selectOption("c1");
  await form.getByLabel(/ظرفیت/).fill("۲٫۵");
  await form.getByLabel(/نوع موتور/).selectOption("inverter");
  await form.getByLabel(/باتری/).selectOption("false");
  await form.locator('[name="category_id"]').selectOption("");
  await expect(form.locator('[name="category_values"]')).toHaveCount(0);
  await form.locator('[name="category_id"]').selectOption("c1");
  await expect(form.getByLabel(/ظرفیت/)).toHaveValue("۲٫۵");
  await expect(form.getByLabel(/نوع موتور/)).toHaveValue("inverter");
  await expect(form.getByLabel(/باتری/)).toHaveValue("false");
  await form.getByLabel("قیمت فروش به تومان").fill("۱۲۳٫۴");
  await verifyViewport(page);
  await page.screenshot({path:info.outputPath("attributes.png"),fullPage:true});
  await page.getByRole("button",{name:"ذخیره",exact:true}).click();
  await expect.poll(()=>writes.find(w=>w.path==="/products")?.body).toMatchObject({price_rial:1234,category_id:"c1",attributes:[
    {attribute_id:"capacity",number_value:2.5},{attribute_id:"motor",option_id:"inverter"},{attribute_id:"battery",bool_value:false}
  ]});
});

test("الگوی صنفی انتخابی و ساخت برند",async({page,baseURL},info)=>{
  await fixture(page,baseURL);
  const fields=[{code:"litres",name:"ظرفیت",unit:"لیتر"},{code:"origin",name:"کشور سازنده"}];
  let applied:string[]=[];
  await page.route("**/admin/category-presets",route=>route.fulfill({json:{data:[{id:"appliances",name:"لوازم خانگی",fields}]}}));
  await page.route("**/admin/categories/c1/attributes",route=>route.fulfill({json:{data:applied.map(code=>({attribute_id:code,name:"ظرفیت",selected:true,required:false,position:0}))}}));
  await page.route("**/admin/categories/c1/presets",route=>{
    applied=route.request().postDataJSON().codes;
    return route.fulfill({json:{data:{added:applied.length}}});
  });
  let brand:{id:string;name:string;slug:string}|undefined;
  await page.route("**/admin/brands",route=>{
    if(route.request().method()==="POST"){
      brand={...route.request().postDataJSON(),id:"b1",description:"",logo_url:""};
      return route.fulfill({json:{data:brand}});
    }
    return route.fulfill({json:{data:brand?[brand]:[]}});
  });
  await page.goto("/admin/products");
  await page.getByRole("button",{name:"دسته‌بندی‌ها",exact:true}).click();
  const panel=page.locator(".category-fields");
  await panel.getByRole("combobox").selectOption("appliances");
  await panel.getByLabel("کشور سازنده").uncheck();
  await verifyViewport(page);
  await panel.screenshot({path:info.outputPath("presets.png")});
  await panel.getByText("افزودن ویژگی‌های انتخابی").click();
  await expect(panel.getByText(/ویژگی به فرم محصول/)).toBeVisible();
  expect(applied).toEqual(["litres"]);
  await page.getByRole("button",{name:"برندها",exact:true}).click();
  await page.getByText("افزودن برند",{exact:true}).click();
  await page.locator('#brands input[name="name"]').fill("بهار");
  await page.getByRole("button",{name:"ثبت برند",exact:true}).click();
  await expect(page.locator(".brand-editor h3")).toHaveText("بهار");
  expect(brand?.slug).toBe("bhar");
  await verifyViewport(page);
});

test("ورود جدول ترکیبی کالا و مدل‌ها",async({page,baseURL},info)=>{
  await fixture(page,baseURL);
  let upload="";
  await page.route("**/api/v1/admin/imports**",async route=>{
    if(route.request().method()==="POST")upload=route.request().postDataBuffer()!.toString();
    await route.fulfill({json:{data:route.request().method()==="POST"?{id:"1"}:[]}});
  });
  await page.goto("/admin/imports");
  const input=page.getByLabel("جدول محصولات");
  const table="نام محصول\tکد کالا\tقیمت\tموجودی\tکد گروه\tنام مدل\nکفش\tA1\t۲۰۰\t۲\tSH\tقرمز\nکیف\tB\t۳۰۰\t۴\t\t\nکفش\tA2\t۴۰۰\t۵\tSH\t";
  await input.fill(table+"قرمز");
  await expect(page.getByText(/نام مدل در همین محصول تکراری/)).toBeVisible();
  await input.fill(table+"آبی");
  await expect(page.locator(".sheet-preview tbody tr")).toHaveCount(3);
  await expect(page.getByText("پیش‌نمایش ۲ محصول در ۳ ردیف")).toBeVisible();
  await page.locator(".sheet-preview").screenshot({path:info.outputPath("models.png")});
  await page.getByText("بررسی بدون ذخیره",{exact:true}).click();
  await expect.poll(()=>upload).toContain('"sheet_row":4');
  const data=JSON.parse(upload.slice(upload.indexOf('{"schema_version"'),upload.lastIndexOf("}")+1));
  expect(data.products).toMatchObject([{external_id:"SH",variants:[{sku:"A1",title:"قرمز",price_rial:2000},{sku:"A2",title:"آبی",on_hand:5}]},{external_id:"B",variants:[{sku:"B"}]}]);
});

test("دسترسی تنظیمات بدون مجوز محتوا",async({page,baseURL})=>{
  await fixture(page,baseURL);
  await page.route("**/api/v1/admin/permissions",route=>route.fulfill({json:{data:["settings.read"]}}));
  await page.route("**/api/v1/store-profile",route=>route.fulfill({json:{data:{name:"نمونه",menu_links:[],footer_links:[]}}}));
  await page.goto("/admin/store");
  await expect(page.getByText("شناسنامه عمومی فروشگاه")).toBeVisible();
  await expect(page.getByLabel("متن اطلاعیه")).toHaveCount(0);
  await page.getByRole("link",{name:"لوگو و اینماد"}).click();
  const nav=page.getByRole("navigation",{name:"ویرایش فروشگاه"});
  await expect(nav.getByText("تصاویر و متن قالب")).toHaveCount(0);
  await nav.getByText("اطلاعیه",{exact:true}).click();
  await expect(page.getByLabel("متن اطلاعیه")).toBeDisabled();
  await verifyViewport(page);
});

test("میانبرهای داشبورد براساس دسترسی",async({page,baseURL},info)=>{
  await fixture(page,baseURL);
  await page.route("**/api/v1/admin/queue-counts",r=>r.fulfill({json:{data:{orders:3,inventory:7}}}));
  await page.route("**/api/v1/admin/catalog/activity**",r=>r.fulfill({json:{data:{queries:[],products:[],demand:[]}}}));
  await page.goto("/admin");
  const nav=page.getByRole("navigation",{name:"دسترسی سریع"});
  await expect(nav.locator('a[href*="processing"] b')).toHaveText("۳");
  await expect(nav.locator('a[href*="low_stock"] b')).toHaveText("۷");
  await expect(nav.locator('a[href*="returns"]')).toHaveCount(0);
  await verifyViewport(page);
  await page.screenshot({path:info.outputPath("dashboard.png")});
  await nav.getByText("ویرایش فروشگاه").click();
  await expect(page).toHaveURL(/admin\/theme-content$/);
});

test("حفظ تغییرات هنگام بازگشت مرورگر",async({page,baseURL})=>{
  await fixture(page,baseURL);
  await page.goto("/admin/theme-content");
  const nav=page.getByRole("navigation",{name:"ویرایش فروشگاه"});
  await nav.getByText("صفحات ثابت").click();
  const title=page.getByLabel("عنوان صفحه",{exact:true});
  await title.fill("تغییر آزمایشی");
  const before=page.url();
  let prompts=0;
  page.on("dialog",async dialog=>{
    prompts++;
    if(prompts===1)await dialog.dismiss();else await dialog.accept();
  });
  await page.evaluate(()=>history.back());
  await expect.poll(()=>prompts).toBe(1);
  await expect(page).toHaveURL(before);
  await expect(title).toHaveValue("تغییر آزمایشی");
  await page.evaluate(()=>history.back());
  await expect(page).toHaveURL(/\/admin\/theme-content$/);
  expect(prompts).toBe(2);
  await page.evaluate(()=>history.forward());
  await expect(page).toHaveURL(before);
  await expect(title).toHaveValue("");
});

test("حفظ برند و دسته در تغییر انتخاب و تب",async({page,baseURL})=>{
  await fixture(page,baseURL);
  const entries=["بهار","پاییز"].map((name,i)=>({...category,description:"",id:"c"+i,logo_url:"",position:i,is_featured:false,name}));
  await page.route("**/admin/brands",r=>r.fulfill({json:{data:entries}}));
  await page.route("**/admin/categories",r=>r.fulfill({json:{data:entries}}));
  await page.goto("/admin/products");
  const tabs=page.getByRole("group",{name:"بخش‌های محصولات"});
  await tabs.getByText("برندها").click();
  let prompts=0;
  page.on("dialog",async dialog=>{
    prompts++;
    if(prompts===3||prompts===5)await dialog.accept();else await dialog.dismiss();
  });
  const brand=page.locator(".brand-editor input:not([type=file])").first();
  await brand.fill("بهار تازه");
  await page.locator(".brand-list button").last().click();
  await expect(brand).toHaveValue("بهار تازه");
  await tabs.getByText("دسته‌بندی‌ها").click();
  await expect(brand).toHaveValue("بهار تازه");
  await tabs.getByText("دسته‌بندی‌ها").click();
  const field=page.locator(".category-editor").getByLabel("نام دسته",{exact:true});
  await field.fill("نو");
  await page.locator(".category-list button").last().click();
  await expect(field).toHaveValue("نو");
  await page.locator(".category-list button").last().click();
  await expect(field).toHaveValue("پاییز");
  await tabs.getByText("برندها").click();
  await expect(brand).toHaveValue("بهار");
  expect(prompts).toBe(5);
  await verifyViewport(page);
});

test("حفظ قیمت و عکس در تغییر حالت محصول",async({page,baseURL})=>{
  const writes=await fixture(page,baseURL);
  await page.goto("/admin/products");
  await page.getByRole("button",{name:"محصول جدید",exact:true}).click();
  const form=page.locator("#product-create-form");
  await form.locator("input[name=name]").fill("کفش ورزشی");
  await form.getByLabel("قیمت فروش به تومان").fill("۱۲۳٫۵");
  await form.locator("input[name=on_hand]").fill("7");
  const toggle=form.getByLabel("این محصول چند رنگ، سایز یا مدل دارد");
  await toggle.check();
  const matrix=form.locator("#variant-matrix");
  await matrix.getByText("افزودن نوع تنوع",{exact:false}).click();
  await matrix.getByRole("button",{name:"رنگ",exact:true}).click();
  await matrix.getByPlaceholder("مثلاً مشکی یا ۲۵۶ گیگ").fill("آبی");
  await matrix.getByRole("button",{name:"آبی",exact:true}).click();
  await expect(matrix.getByLabel("قیمت آبی")).toHaveValue("123.5");
  await expect(matrix.getByLabel("موجودی آبی")).toHaveValue("0");
  await matrix.getByLabel("موجودی آبی").fill("2");
  await matrix.getByLabel("انتخاب عکس‌های آبی").setInputFiles({
    name:"blue.png",mimeType:"image/png",
    buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64"),
  });
  const image=matrix.getByAltText("blue.png");
  await expect(image).toBeVisible();
  await toggle.uncheck();
  await expect(matrix).toBeHidden();
  await expect(form.locator("input[name=on_hand]")).toHaveValue("7");
  await expect(form.locator("input[name=price_rial]")).toHaveValue("1235");
  expect(await form.evaluate(f=>new FormData(f as HTMLFormElement).has("variant_rows"))).toBe(false);
  const save=page.getByRole("button",{name:"ذخیره",exact:true});
  let confirmed=false;
  page.once("dialog",async d=>{confirmed=d.message().includes("محصول ساده");await d.dismiss()});
  await save.click();
  expect(confirmed).toBe(true);
  await toggle.check();
  await expect(image).toBeVisible();
  await expect(matrix.getByLabel("موجودی آبی")).toHaveValue("2");
  await matrix.getByLabel("قیمت مشترک (تومان)").fill("۲۵۰٫۵");
  await save.click();
  await expect(matrix.getByLabel("قیمت مشترک (تومان)")).toBeFocused();
  expect(writes.filter(w=>w.path==="/products"&&w.method==="POST")).toHaveLength(0);
  await matrix.getByRole("button",{name:/اعمال روی/}).click();
  await expect(matrix.getByLabel("قیمت آبی")).toHaveValue("250.5");
  await expect.poll(()=>form.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await expect.poll(()=>matrix.locator(".matrix-scroll").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await matrix.locator(".matrix-scroll").evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
  await expect(matrix.getByLabel("موجودی آبی")).toBeInViewport({ratio:0.95});
  await expect(image).toBeInViewport({ratio:0.95});
  await matrix.locator(".matrix-scroll").screenshot({scale:"css",path:"/tmp/variant-create-"+test.info().project.name+".png"});
});

test("ساخت و انتخاب دسته و برند داخل فرم محصول",async({page,baseURL},info)=>{
  const writes=await fixture(page,baseURL);
  const added:{name:string;parent_id?:string;slug:string}[]=[];
  await page.route("**/admin/categories",async route=>{
    if(route.request().method()==="GET")return route.fulfill({json:{data:[category]}});
    const body=route.request().postDataJSON();
    added.push(body);
    return route.fulfill({json:{data:{id:"c2",name:body.name,slug:body.slug}}});
  });
  await page.route("**/admin/categories/c2/attributes",route=>route.fulfill({json:{data:[]}}));
  await page.route("**/admin/brands",async route=>{
    if(route.request().method()==="GET")return route.fulfill({json:{data:[]}});
    const body=route.request().postDataJSON();
    added.push(body);
    return route.fulfill({json:{data:{id:"b2",...body}}});
  });
  await page.goto("/admin/products");
  await page.getByRole("button",{name:"محصول جدید",exact:true}).click();
  const form=page.locator("#product-create-form");
  await form.locator('[name="name"]').fill("جاروبرقی شارژی");
  const dialog=page.getByRole("dialog");
  await form.getByRole("button",{name:"جست‌وجو یا افزودن دسته"}).click();
  await dialog.getByLabel("نام دسته").fill("شارژی");
  await dialog.getByLabel("دستهٔ بالاتر").selectOption("c1");
  await expect.poll(()=>dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await dialog.screenshot({path:"/tmp/reference-"+info.project.name+".png",scale:"css"});
  await dialog.getByRole("button",{name:"افزودن و انتخاب دسته"}).click();
  await expect(form.locator('[name="category_id"]')).toHaveValue("c2");
  expect(added[0]).toMatchObject({name:"شارژی",parent_id:"c1"});
  const brand=form.getByRole("button",{name:"جست‌وجو یا افزودن برند"});
  await brand.click();
  await dialog.getByLabel("نام برند").fill("کیان");
  page.once("dialog",d=>d.dismiss());
  await page.keyboard.press("Escape");
  await expect(dialog.getByLabel("نام برند")).toHaveValue("کیان");
  await dialog.getByRole("button",{name:"افزودن و انتخاب برند"}).click();
  await expect(form.locator('[name="brand_id"]')).toHaveValue("b2");
  await brand.click();
  await dialog.getByLabel("نام برند").fill(" كيان ");
  await dialog.getByRole("button",{name:"انتخاب برند",exact:true}).click();
  await expect(dialog).toHaveCount(0);
  expect(added).toHaveLength(2);
  expect(writes.filter(w=>w.path==="/products")).toHaveLength(0);
  await expect(form.locator('[name="name"]')).toHaveValue("جاروبرقی شارژی");
  await page.getByRole("button",{name:"ذخیره",exact:true}).click();
  await expect.poll(()=>writes.find(w=>w.path==="/products")?.body).toMatchObject({category_id:"c2",brand_id:"b2"});
});

test("مسیر تصویر دسته و حفظ لوگوی ذخیره‌نشده",async({page,baseURL})=>{
  await fixture(page,baseURL);
  await page.route("**/api/v1/admin/permissions",route=>route.fulfill({json:{data:["content.read","settings.read","settings.write","catalog.read","catalog.write"]}}));
  await page.route("**/commerce-editor.json",route=>route.fulfill({json:{version:1,features:{showcase:false,gallery:true}}}));
  const second={...category,id:"c2",name:"کفش",slug:"shoes",description:"",parent_id:""};
  await page.route("**/api/v1/admin/categories",route=>route.fulfill({json:{data:[category,second]}}));
  await page.route("**/api/v1/categories",route=>route.fulfill({json:{data:[{...second,count:2}]}}));
  await page.route("**/api/v1/storefront-palette",route=>route.fulfill({json:{data:[]}}));
  await page.route("**/api/v1/store-profile",route=>route.fulfill({json:{data:{name:"نمونه",logo_url:"",menu_links:[],footer_links:[]}}}));
  await page.route("**/media/logo.png",route=>route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72"/>'}));
  await page.route("**/api/v1/admin/store-profile/media",route=>route.fulfill({json:{data:{url:"/media/logo.png"}}}));
  await page.goto("/admin/store?area=images");
  const save=page.getByRole("button",{name:"ذخیره تصاویر و اینماد"});
  await expect(save).toBeDisabled();
  await page.getByLabel("لوگوی مشترک هدر و فوتر",{exact:true}).setInputFiles({name:"logo.png",mimeType:"image/png",buffer:Buffer.from("sample")});
  await expect(save).toBeEnabled();
  await page.getByText("تصاویر گالری و راهنمای خرید در قالب‌های سازگار").click();
  const link=page.getByRole("link",{name:"ویرایش تصویر دستهٔ کفش"});
  await expect(link).toHaveAttribute("href","/admin/products?area=categories&category=c2");
  page.once("dialog",d=>d.dismiss());
  await link.click();
  await expect(save).toBeEnabled();
  await expect(page.locator('.home-image-card img[src$="/media/logo.png"]')).toHaveCount(1);
  page.once("dialog",d=>d.accept());
  await link.click();
  await expect(page.locator(".category-editor h3").first()).toHaveText("کفش",{timeout:15000});
});

test("ارسال با مبلغ تومانی، شناسه خودکار و حفظ هزینه قبلی",async({page,baseURL},info)=>{
  await fixture(page,baseURL);
  await page.route("**/api/v1/admin/permissions",r=>r.fulfill({json:{data:["settings.read","settings.write"]}}));
  await page.route("**/api/v1/store-profile",r=>r.fulfill({json:{data:{name:"نمونه",menu_links:[],footer_links:[]}}}));
  await page.route("**/commerce-editor.json",r=>r.fulfill({json:{version:1,features:{menu:false,announcement:false,gallery:false}}}));
  const writes:Array<{method:string;data:Record<string,unknown>}>=[];
  let reads=0;
  await page.route("**/api/v1/admin/shipping-methods",r=>{
    const method=r.request().method();
    if(method==="GET"){
      reads++;
      return r.fulfill({json:{data:[{code:"post",name:"پست پیشتاز",base_price_rial:456789,free_from_subtotal_rial:20000000,is_active:true,delivery_note:"",provinces:[]}]}});
    }
    const data=r.request().postDataJSON();
    writes.push({method,data});
    return r.fulfill({json:{data}});
  });
  await page.goto("/admin/store");
  await expect(page.getByText("شناسنامه عمومی فروشگاه")).toBeVisible();
  expect(reads).toBe(0);
  const links=page.getByRole("navigation",{name:"تنظیمات مرتبط"});
  await expect(links.getByRole("link")).toHaveCount(2);
  await expect(links.getByText("منو و تماس")).toHaveCount(0);
  const shipping=page.getByRole("button",{name:"روش‌های ارسال"});
  await shipping.click();
  const post=page.getByRole("button",{name:/پست پیشتاز/});
  await expect(post).toContainText("۴۵٬۶۷۸٫۹ تومان");
  await post.click();
  const cost=page.getByLabel("هزینه ثابت (تومان)");
  const threshold=page.getByLabel(/حداقل خرید برای ارسال رایگان/);
  const save=page.getByRole("button",{name:"ذخیره روش ارسال"});
  await expect(cost).toHaveValue("۴۵٬۶۷۸٫۹");
  await expect(threshold).toHaveValue("۲٬۰۰۰٬۰۰۰");
  await expect(save).toBeDisabled();
  await page.getByLabel("زمان تحویل و شرایط ارسال").fill("دو روز کاری");
  await save.click();
  await expect(page.getByText(/پست پیشتاز» ذخیره/)).toBeVisible();
  expect(writes[0]).toMatchObject({method:"PUT",data:{code:"post",base_price_rial:456789,free_from_subtotal_rial:20000000}});
  await page.getByRole("button",{name:"افزودن روش ارسال"}).click();
  await page.getByLabel("نام روش ارسال").fill("پیک شهری");
  await expect(page.getByLabel("شناسهٔ روش ارسال")).toBeHidden();
  await cost.fill("۴۵٬۰۰۰");
  await threshold.fill("۰");
  await expect(save).toBeDisabled();
  await threshold.fill("۱۰۰۰۰۰۰");
  await page.getByLabel(/استان‌های تحت پوشش/).fill("تهران");
  await page.getByRole("button",{name:"مشخصات فروشگاه"}).click();
  await expect(cost).toBeHidden();
  await shipping.click();
  await expect(cost).toHaveValue("۴۵٬۰۰۰");
  page.once("dialog",d=>d.dismiss());
  await post.click();
  await expect(cost).toHaveValue("۴۵٬۰۰۰");
  await verifyViewport(page);
  if(info.project.name==="mobile"){
    const positions=await page.locator(".admin-topbar > *").evaluateAll(items=>items.filter(item=>item.getClientRects().length>0).map(item=>{
      const r=item.getBoundingClientRect();
      return r.y+r.height/2;
    }));
    expect(Math.max(...positions)-Math.min(...positions)).toBeLessThan(3);
  }
  await page.screenshot({path:info.outputPath("shipping.png"),fullPage:true});
  await save.click();
  await expect(page.getByText(/پیک شهری» ذخیره/)).toBeVisible();
  expect(writes[1]).toMatchObject({method:"POST",data:{name:"پیک شهری",code:expect.stringMatching(/^ship-[a-f0-9]{16}$/),base_price_rial:450000,free_from_subtotal_rial:10000000,provinces:["تهران"]}});
  expect(writes).toHaveLength(2);
  await links.getByText("لوگو و اینماد").click();
  await expect(page.getByText("اینماد پایین سایت")).toBeVisible();
  await expect(page.locator(".home-image-card img")).toHaveCount(0);
  await expect(page.getByText("پیش‌نمایش لینک استعلام اینماد")).toHaveCount(0);
  await page.getByLabel("شناسهٔ رسمی اینماد").fill("123");
  await page.getByLabel("کد رسمی اینماد").fill("code");
  await expect(page.getByText("پیش‌نمایش لینک استعلام اینماد")).toHaveAttribute("href",/id=123&Code=code/);
  const nav=page.getByRole("navigation",{name:"ویرایش فروشگاه"});
  await expect(nav.getByText("مشخصات و ارسال")).toBeVisible();
  await expect(nav.getByText("منو و تماس")).toBeHidden();
  await expect(nav.getByText("اطلاعیه",{exact:true})).toBeHidden();
  await verifyViewport(page);
});

test("ثبت یکپارچه مدل‌ها و اصلاح ردیف نامعتبر",async({page,baseURL})=>{
  const writes=await fixture(page,baseURL);
  const bodies:Record<string,unknown>[]=[];
  await page.route("**/api/v1/admin/products/p1",route=>route.fulfill({json:{data:draft("p1","پیراهن")}}));
  await page.route("**/api/v1/admin/products",async route=>{
    if(route.request().method()!=="POST")return route.fallback();
    bodies.push(route.request().postDataJSON());
    if(bodies.length===1)return route.fulfill({status:409,json:{error:{message:"کد مدل آبی تکراری است."}}});
    await route.fulfill({json:{data:{id:"p1",variant_id:"v1"}}});
  });
  await page.goto("/admin/products");
  await page.getByRole("button",{name:"محصول جدید",exact:true}).click();
  const form=page.locator("#product-create-form");
  await form.locator('[name="name"]').fill("پیراهن");
  await form.getByLabel("این محصول چند رنگ، سایز یا مدل دارد").check();
  const matrix=form.locator("#variant-matrix");
  await matrix.getByText("افزودن نوع تنوع",{exact:false}).click();
  await matrix.getByRole("button",{name:"رنگ",exact:true}).click();
  for(const color of ["قرمز","آبی"]){
    await matrix.getByPlaceholder("مثلاً مشکی یا ۲۵۶ گیگ").fill(color);
    await matrix.getByRole("button",{name:color,exact:true}).click();
  }
  await matrix.getByLabel("قیمت مشترک (تومان)").fill("۱٬۲۰۰٫۵");
  await matrix.getByLabel("موجودی هر مدل").fill("۳");
  await matrix.getByRole("button",{name:/اعمال روی/}).click();
  const save=page.getByRole("button",{name:"ذخیره",exact:true});
  await save.click();
  await expect(page.getByText("کد مدل آبی تکراری است.")).toBeVisible();
  await expect(matrix.getByLabel("موجودی قرمز")).toHaveValue("3");
  await matrix.getByLabel("SKU آبی").fill("BLUE-NEW");
  await save.click();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole("heading",{name:"پیراهن",exact:true})).toBeVisible();
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toMatchObject({name:"پیراهن",variants:[
    {title:"قرمز",price_rial:12005,on_hand:3,option_ids:["red"]},
    {title:"آبی",sku:"BLUE-NEW",price_rial:12005,on_hand:3,option_ids:["blue"]}
  ]});
  expect(writes.filter(w=>w.path.includes("/variants"))).toEqual([]);
});

for(const mode of ["same","reload","discard"])test("ادامه ذخیره پیش‌نویس پس از قطع بارگذاری "+mode,async({page,baseURL})=>{
  const writes=await fixture(page,baseURL);
  let attempts=0;
  let owner="seller";
  let state="draft";
  await page.route("**/api/v1/me",route=>route.fulfill({json:{data:{id:owner}}}));
  await page.route("**/api/v1/admin/products/p2",route=>route.fulfill({json:{data:{
    ...draft("p2","کفش"),state,media:[{id:"first",position:0,url:thumb,kind:"image",alt:"کفش",is_primary:true}]
  }}}));
  await page.route("**/api/v1/admin/media",async route=>{
    attempts++;
    if(attempts===2)return route.fulfill({status:503,json:{error:{message:"ارتباط قطع شد."}}});
    await route.fulfill({json:{data:{url:"/media/"+attempts+".png",mime_type:"image/png"}}});
  });
  await page.goto("/admin/products");
  await page.getByRole("button",{name:"محصول جدید",exact:true}).click();
  const form=page.locator("#product-create-form");
  await form.locator('[name="name"]').fill("کفش");
  await form.getByText("وزن، گارانتی و نصب",{exact:true}).click();
  await form.locator('[name="warranty_provider"]').fill("ضمانت کفش");
  await form.getByText("نشانی صفحه و سئو",{exact:true}).click();
  await form.locator('[name="seo_title"]').fill("کفش ورزشی");
  const buffer=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64");
  await form.getByLabel("انتخاب تصاویر محصول").setInputFiles(["first.png","second.png"].map(name=>({name,mimeType:"image/png",buffer})));
  await expect(form.locator(".admin-create-image-list article")).toHaveCount(2);
  await page.getByRole("button",{name:"ذخیره",exact:true}).click();
  await expect(page.getByText(/ارتباط قطع شد/)).toBeVisible();
  await expect(page.getByText(/تا ۲۴ ساعت/)).toBeVisible();
  const resume=page.getByRole("button",{name:"ادامهٔ ذخیره"});
  if(mode!=="same"){
    page.on("dialog",dialog=>dialog.accept());
    owner="another-seller";
    const checked=page.waitForResponse("**/api/v1/me");
    await page.reload();
    await checked;
    await expect(page.getByRole("button",{name:"محصول جدید",exact:true})).toBeVisible();
    await expect(resume).toHaveCount(0);
    owner="seller";
    await page.reload();
    await expect(page.getByText("ذخیرهٔ «کفش» کامل نشد")).toBeVisible();
    const fonts=await page.evaluate(async()=>Promise.all([400,700].map(async weight=>{
      const faces=await document.fonts.load(`${weight} 15px "Noto Sans Arabic"`,"ذخیره");
      return faces.some(face=>face.status==="loaded");
    })));
    expect(fonts).toEqual([true,true]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
    if(mode==="reload"){
      const otherTab=await page.context().newPage();
      await otherTab.route("**/*",route=>route.fulfill({body:"<html></html>",contentType:"text/html"}));
      await otherTab.goto(new URL("/admin/products",baseURL).href);
      await otherTab.evaluate(()=>new Promise<void>(ready=>{
        void navigator.locks.request("product-save-p2",()=>new Promise<void>(()=>ready()));
      }));
      await resume.click();
      await expect(page.getByText(/در صفحهٔ دیگری/)).toBeVisible();
      expect(attempts).toBe(2);
      await otherTab.close();
    }
    if(mode==="discard"){
      state="active";
      await resume.click();
      await expect(page.getByText(/محصول تغییر کرده است/)).toBeVisible();
      await page.getByRole("button",{name:"حذف نسخهٔ محلی"}).click();
      await expect(resume).toHaveCount(0);
      expect(attempts).toBe(2);
      expect(writes.some(w=>w.method==="DELETE")).toBe(false);
      return;
    }
  }
  await resume.click();
  await expect.poll(()=>writes.filter(w=>w.path==="/products/p2/media").map(w=>w.body.position)).toEqual([0,1]);
  expect(writes.filter(w=>w.path==="/products"&&w.method==="POST")).toHaveLength(1);
  expect(attempts).toBe(3);
  await expect.poll(()=>page.evaluate(async()=>new Promise<number>(resolve=>{
    const db=indexedDB.open("commerce-product-recovery");
    db.onsuccess=()=>{
      const count=db.result.transaction("files").objectStore("files").count();
      count.onsuccess=()=>{db.result.close();resolve(count.result)};
    };
  }))).toBe(0);
  expect(writes.filter(w=>w.path==="/products/p2/seo").map(w=>w.body.title)).toEqual(["کفش ورزشی"]);
  expect(writes.filter(w=>w.path==="/products/p2/service-info").map(w=>w.body.warranty_provider)).toEqual(["ضمانت کفش"]);
  expect(writes.some(w=>w.method==="PATCH")).toBe(false);
  await expect(page.getByRole("heading",{name:"کفش",exact:true})).toBeVisible();
  await expect(page.locator(".product-page-heading .product-state")).toHaveText("پیش‌نویس");
});

test("بازیابی فرم ثبت‌نشده، قیمت و عکس مدل پس از بازخوانی",async({page,baseURL})=>{
  const writes=await fixture(page,baseURL);
  let owner="seller";
  await page.route("**/api/v1/me",route=>route.fulfill({json:{data:{id:owner}}}));
  await page.goto("/admin/products");
  await page.getByRole("button",{name:"محصول جدید",exact:true}).click();
  const form=page.locator("#product-create-form");
  await form.locator('[name="name"]').fill("کفش دویدن");
  await form.locator('[name="short_description"]').fill("کفی نرم");
  await form.locator(".admin-richtext-surface").fill("توضیحات کفش دویدن");
  await form.getByLabel("قیمت فروش به تومان").fill("۱۲۳٫۵");
  await form.locator("input[name=on_hand]").fill("7");
  await form.locator('[name="state"]').selectOption("active");
  const buffer=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64");
  await form.getByLabel("انتخاب تصاویر محصول").setInputFiles({name:"shoe.png",mimeType:"image/png",buffer});
  const toggle=form.getByLabel("این محصول چند رنگ، سایز یا مدل دارد");
  await toggle.check();
  const matrix=form.locator("#variant-matrix");
  await matrix.getByText("افزودن نوع تنوع",{exact:false}).click();
  await matrix.getByRole("button",{name:"رنگ",exact:true}).click();
  await matrix.getByPlaceholder("مثلاً مشکی یا ۲۵۶ گیگ").fill("آبی");
  await matrix.getByRole("button",{name:"آبی",exact:true}).click();
  await matrix.getByLabel("موجودی آبی").fill("2");
  await matrix.getByLabel("SKU آبی").fill("SHOE-BLUE");
  await matrix.getByLabel("انتخاب عکس‌های آبی").setInputFiles({name:"blue.png",mimeType:"image/png",buffer});
  await expect(matrix.getByAltText("blue.png")).toBeVisible();
  await expect(page.getByText(/فرم در این مرورگر ذخیره شد/)).toBeVisible();
  page.on("dialog",dialog=>dialog.accept());
  owner="other";
  const checked=page.waitForResponse("**/api/v1/me");
  await page.reload();
  await checked;
  const resume=page.getByRole("button",{name:"ادامهٔ تکمیل فرم"});
  await expect(page.getByRole("button",{name:"محصول جدید",exact:true})).toBeVisible();
  await expect(resume).toHaveCount(0);
  owner="seller";
  await page.reload();
  await resume.click();
  await expect(form.locator('[name="name"]')).toHaveValue("کفش دویدن");
  await expect(form.locator('[name="state"]')).toHaveValue("draft");
  await expect(form.locator('[name="short_description"]')).toHaveValue("کفی نرم");
  await expect(form.locator(".admin-richtext-surface")).toContainText("توضیحات کفش دویدن");
  await expect(form.locator(".admin-create-image-list img")).toBeVisible();
  await expect(matrix.getByAltText("blue.png")).toBeVisible();
  await expect(matrix.getByLabel("موجودی آبی")).toHaveValue("2");
  await expect(matrix.getByLabel("SKU آبی")).toHaveValue("SHOE-BLUE");
  await expect(matrix.getByLabel("قیمت آبی")).toHaveValue("123.5");
  await toggle.uncheck();
  await expect(form.locator("input[name=on_hand]")).toHaveValue("7");
  await expect(form.locator("input[name=price_rial]")).toHaveValue("1235");
  await page.getByRole("button",{name:"بازگشت به محصولات"}).click();
  await page.getByRole("button",{name:"حذف فرم محلی"}).click();
  await expect(resume).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("ثبت فرم محلی فقط یک محصول می‌سازد و فرم را پاک می‌کند",async({page,baseURL})=>{
  const writes=await fixture(page,baseURL);
  await page.route("**/api/v1/admin/products/p2",route=>route.fulfill({json:{data:draft("p2","کالای محلی")}}));
  await page.goto("/admin/products");
  await page.getByRole("button",{name:"محصول جدید",exact:true}).click();
  const form=page.locator("#product-create-form");
  await form.locator('[name="name"]').fill("کالای محلی");
  await form.getByLabel("قیمت فروش به تومان").fill("۲۵۰۰");
  await page.getByRole("button",{name:"بازگشت به محصولات"}).click();
  await page.getByRole("button",{name:"ادامهٔ تکمیل فرم"}).click();
  await page.getByRole("button",{name:"ذخیره",exact:true}).click();
  await expect(page.getByRole("heading",{name:"کالای محلی",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"بازگشت به محصولات"}).click();
  await expect(page.getByRole("button",{name:"محصول جدید",exact:true})).toBeVisible();
  const count=await page.evaluate(()=>new Promise<number>(resolve=>{
    const db=indexedDB.open("commerce-product-forms");
    db.onsuccess=()=>{
      const count=db.result.transaction("forms").objectStore("forms").count();
      count.onsuccess=()=>{db.result.close();resolve(count.result)};
    };
  }));
  expect(count).toBe(0);
  expect(writes.filter(w=>w.path==="/products").map(w=>w.body.price_rial)).toEqual([25000]);
});

test("فرم محلی قدیمی در تب دیگر نمی‌تواند نسخهٔ تازه را ثبت یا حذف کند",async({page,baseURL})=>{
  const writes=await fixture(page,baseURL);
  await page.goto("/admin/products");
  await page.getByRole("button",{name:"محصول جدید",exact:true}).click();
  const field=page.locator('#product-create-form [name="name"]');
  await field.fill("ویرایش نخست");
  await expect(page.getByText(/فرم در این مرورگر ذخیره شد/)).toBeVisible();
  const second=await page.context().newPage();
  await fixture(second,baseURL);
  await second.goto("/admin/products");
  await second.getByRole("button",{name:"ادامهٔ تکمیل فرم"}).click();
  await second.locator('#product-create-form [name="name"]').fill("ویرایش دوم");
  await second.getByRole("button",{name:"بازگشت به محصولات"}).click();
  await expect(second.getByText("ویرایش دوم",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"ذخیره",exact:true}).click();
  await expect(page.getByRole("status").filter({hasText:"این فرم در صفحهٔ دیگری"})).toBeVisible();
  expect(writes).toEqual([]);
  await second.getByRole("button",{name:"ادامهٔ تکمیل فرم"}).click();
  await expect(second.locator('#product-create-form [name="name"]')).toHaveValue("ویرایش دوم");
  await second.close();
});

test("حفظ هشدار ثبت نامشخص فرم محلی و جلوگیری از ارسال دوباره",async({page,baseURL})=>{
  await fixture(page,baseURL);
  let count=0;
  await page.route("**/api/v1/admin/products",route=>{
    if(route.request().method()!=="POST")return route.fallback();
    count++;
    return route.abort("connectionreset");
  });
  await page.goto("/admin/products");
  await page.getByRole("button",{name:"محصول جدید",exact:true}).click();
  await page.locator('#product-create-form [name="name"]').fill("کالای بررسی");
  const save=page.getByRole("button",{name:"ذخیره",exact:true});
  await save.click();
  await expect(page.getByText(/نتیجهٔ ثبت مشخص نیست/)).toBeVisible();
  await page.getByRole("button",{name:"بازگشت به محصولات"}).click();
  await expect(page.getByText(/نتیجهٔ ثبت نامشخص است/)).toBeVisible();
  page.once("dialog",dialog=>dialog.accept());
  await page.getByRole("button",{name:"ادامهٔ تکمیل فرم"}).click();
  let asked=false;
  page.once("dialog",dialog=>{asked=dialog.message().includes("پاسخ ثبت قبلی");return dialog.dismiss()});
  await save.click();
  expect(asked).toBe(true);
  expect(count).toBe(1);
});

test("بازگشت به فرم محلی پس از قطع پاسخ با همان شناسهٔ ثبت",async({page,baseURL})=>{
  const writes=await fixture(page,baseURL);
  const keys:string[]=[];
  await page.route("**/api/v1/admin/products",route=>{
    if(route.request().method()!=="POST")return route.fallback();
    keys.push(route.request().headers()["idempotency-key"]);
    if(keys.length===1)return route.abort("connectionreset");
    return route.fulfill({json:{data:{id:"p2",replayed:true}}});
  });
  await page.route("**/api/v1/admin/products/p2",route=>route.fulfill({json:{data:draft("p2","کفش")}}));
  await page.goto("/admin/products");
  await page.getByRole("button",{name:"محصول جدید",exact:true}).click();
  await page.locator('#product-create-form [name="name"]').fill("کفش");
  const save=page.getByRole("button",{name:"ذخیره",exact:true});
  await save.click();
  await expect(page.getByText(/نتیجهٔ ثبت مشخص نیست/)).toBeVisible();
  page.on("dialog",dialog=>dialog.accept());
  await page.reload();
  await page.getByRole("button",{name:"ادامهٔ تکمیل فرم"}).click();
  await save.click();
  await expect(page.getByRole("heading",{name:"کفش",exact:true})).toBeVisible();
  expect(keys[0]).toMatch(/^product-[a-f0-9]+$/);
  expect(keys).toEqual([keys[0],keys[0]]);
  expect(writes.some(w=>w.method==="PATCH")).toBe(false);
});

test("جست‌وجوی کار، ورود مستقیم و جلوگیری از حذف تغییرات سرویس",async({page,baseURL},info)=>{
  await fixture(page,baseURL);
  await page.route("**/api/v1/admin/permissions",route=>route.fulfill({json:{data:["analytics","orders","catalog","customers","returns","reviews","imports","promotions","content","settings","users","roles"].map(k=>k+".read").concat("settings.write","catalog.write")}}));
  await page.route("**/api/v1/admin/queue-counts",route=>route.fulfill({json:{data:{orders:4,returns:1,inventory:9}}}));
  await page.goto("/admin");
  await expect(page.locator(".analytics-kpis article")).toHaveCount(4);
  await verifyViewport(page);
  await page.screenshot({path:info.outputPath("overview.png")});
  await page.locator(".work-search").click();
  const search=page.getByRole("textbox",{name:"نام بخش یا کار"});
  await search.fill("ثبت كالا");
  await search.press("Enter");
  await expect(page.locator("#catalog-create")).toBeVisible();
  await verifyViewport(page);
  await page.keyboard.press("Control+k");
  await search.fill("پرداخت");
  await page.locator(".work-finder a").filter({hasText:"درگاه پرداخت"}).first().click();
  await expect(page.locator(".integration-card")).toHaveCount(1);
  await expect(page.locator(".integration-card h3")).toContainText("پرداخت");
  await verifyViewport(page);
  await page.screenshot({path:info.outputPath("services.png")});
  await page.locator(".integration-switch").click();
  page.once("dialog",d=>d.dismiss());
  await page.locator(".work-tabs").getByText("پیامک").click();
  await expect(page.locator(".integration-card h3")).toContainText("پرداخت");
  page.once("dialog",d=>d.accept());
  await page.locator(".work-tabs").getByText("پیامک").click();
  await expect(page.locator(".integration-card h3")).toContainText("پیامک");
});

test("تکمیل تنظیمات بدون از دست رفتن تغییرات و ذخیره همزمان",async({page,baseURL},info)=>{
  await fixture(page,baseURL);
  await page.route("**/api/v1/admin/permissions",r=>r.fulfill({json:{data:["settings.read","settings.write"]}}));
  let attempts=0,release:()=>void=()=>{};
  const pending=new Promise<void>(resolve=>{release=resolve});
  await page.route("**/api/v1/admin/settings/integrations",async r=>{
    if(++attempts===1)return r.fulfill({status:503,json:{error:{message:"temporary"}}});
    return r.fulfill({json:{data:[]}});
  });
  await page.route("**/api/v1/admin/settings/integrations/payment",async r=>{
    const body=r.request().postDataJSON();await pending;
    await r.fulfill({json:{data:{kind:"payment",...body,secret_configured:true}}});
  });
  await page.goto("/admin/settings");
  await page.getByRole("button",{name:"تلاش دوباره",exact:true}).click();
  await expect(page.locator(".integration-card")).toHaveCount(1);
  await page.locator(".integration-switch").click();
  await page.getByRole("button",{name:"ذخیره تنظیمات درگاه"}).click();
  await expect(page.locator(".integration-switch input")).toBeDisabled();
  await expect(page.locator(".integration-card select")).toBeDisabled();
  release();
  await expect(page.getByText("تنظیمات درگاه پرداخت ذخیره شد.",{exact:true})).toBeVisible();
  await page.locator(".work-tabs").getByText("اتصال کد کالا").click();
  await page.route("**/api/v1/admin/settings/external-keys/**",r=>r.fulfill({json:{data:{external_id:r.request().method()==="PUT"?r.request().postDataJSON().external_id:"old"}}}));
  await page.getByPlaceholder("SKU",{exact:true}).fill("SKU1");
  await page.getByRole("button",{name:"یافتن شناسه"}).click();
  const key=page.getByLabel("شناسه در سامانه بیرونی",{exact:true});
  await key.fill("new");
  page.once("dialog",d=>d.dismiss());
  await page.getByRole("combobox",{name:"سامانه",exact:true}).evaluate((node:HTMLSelectElement)=>{
    node.value="accounting";node.dispatchEvent(new Event("change",{bubbles:true}));
  });
  await expect(key).toHaveValue("new");
  await expect(page.getByRole("combobox",{name:"سامانه",exact:true})).toHaveValue("torob");
  page.once("dialog",d=>d.dismiss());
  await page.locator(".work-tabs").getByText("پیامک",{exact:true}).click();
  await expect(key).toHaveValue("new");
  await page.getByRole("button",{name:"ذخیره تطبیق",exact:true}).click();
  await expect(page.getByText("تطبیق شناسه به‌روز شد.",{exact:true})).toBeVisible();
  await expect(key).toHaveValue("new");
  await page.locator(".work-tabs").getByText("پیامک",{exact:true}).click();
  await expect(page.locator(".integration-card h3")).toContainText("پیامک");
  await verifyViewport(page);
  await page.screenshot({path:info.outputPath("settings-finished.png")});
});

test("راهنمای خطاهای انتشار همان ورودی را باز می‌کند",async({page,baseURL},info)=>{
  const writes=await fixture(page,baseURL);
  await page.goto("/admin/products?area=create");
  await page.locator('#product-create-form [name="name"]').fill("محصول تازه");
  await page.getByLabel("وضعیت انتشار",{exact:true}).selectOption("active");
  await page.getByRole("button",{name:"ذخیره",exact:true}).click();
  const summary=page.getByRole("region",{name:"موارد نیازمند تکمیل"});
  await expect(summary).toBeFocused();
  await expect(summary.getByRole("button")).toHaveCount(5);
  await summary.getByRole("button",{name:"معرفی کوتاه را برای انتشار بنویسید.",exact:true}).click();
  await expect(page.locator('[name="short_description"]')).toBeFocused();
  await summary.getByRole("button",{name:"قیمت فروش باید بیشتر از صفر باشد.",exact:true}).click();
  await expect(page.getByRole("textbox",{name:"قیمت فروش به تومان",exact:true})).toBeFocused();
  await summary.getByRole("button",{name:"توضیحات را برای انتشار بنویسید.",exact:true}).click();
  await expect(page.locator('[contenteditable="true"]')).toBeFocused();
  await expect(page.locator("html")).toHaveAttribute("dir","rtl");
  expect(writes.filter(w=>w.path==="/products")).toHaveLength(0);
  let release:()=>void=()=>{};
  const pending=new Promise<void>(resolve=>{release=resolve});
  await page.route("**/api/v1/admin/products",async r=>{
    if(r.request().method()==="POST")await pending;
    await r.fallback();
  });
  await page.getByLabel("وضعیت انتشار",{exact:true}).selectOption("draft");
  await page.getByRole("button",{name:"ذخیره",exact:true}).click();
  await expect(page.locator("#product-create-form")).toHaveAttribute("inert","");
  release();
  await expect.poll(()=>writes.filter(w=>w.path==="/products").length).toBe(1);
  await expect(page.locator("#product-create-errors")).toHaveCount(0);
});

test("رابط ویرایش محصول مقصد فروشگاه و محدوده ذخیره را روشن می‌کند",async({page,baseURL},info)=>{
  test.skip(!process.env.ADMIN_STOREFRONT_URL,"Requires storefront origin");
  await fixture(page,baseURL);
  await page.route("**/api/v1/admin/products/p1",r=>r.fulfill({json:{data:{
    ...draft("p1","محصول منتشرشده"),state:"active",slug:"published-item"
  }}}));
  await page.goto("/admin/products?entry=p1");
  const link=page.getByRole("link",{name:"مشاهده در فروشگاه"});
  await expect(link).toHaveAttribute("href",new URL("/product/published-item",process.env.ADMIN_STOREFRONT_URL).href);
  await expect(link).toHaveAttribute("target","_blank");
  await page.locator('#admin-product-info [name="name"]').fill("نام تازه محصول");
  await expect(page.locator(".product-save-hint")).toContainText("قیمت، موجودی و سایر بخش‌ها");
  await verifyViewport(page);
  await page.screenshot({path:info.outputPath("product-save-scope.png")});
});

test("کتابخانه مشترک برای برند و دسته با جست‌وجو و ذخیره صریح",async({page,baseURL},info)=>{
 await fixture(page,baseURL);
 let brand={id:"library-brand",name:"برند نمونه",slug:"brand",description:"",logo_url:""};
 let cat={...category,description:"",image_url:""};
 const writes:Array<Record<string,unknown>>=[];
 await page.route("**/api/v1/admin/brands**",r=>{
   if(r.request().method()==="PATCH"){const changes=r.request().postDataJSON();writes.push(changes);brand={...brand,...changes};return r.fulfill({json:{data:brand}})}
   return r.fulfill({json:{data:[brand]}});
 });
 await page.route("**/api/v1/admin/categories**",r=>{
   const url=new URL(r.request().url());
   if(url.pathname.endsWith("/attributes"))return r.fulfill({json:{data:[]}});
   if(r.request().method()==="PATCH"){const changes=r.request().postDataJSON();writes.push(changes);cat={...cat,...changes};return r.fulfill({json:{data:cat}})}
   return r.fulfill({json:{data:[cat]}});
 });
 let failed=false;
 await page.route("**/api/v1/admin/content/media-library**",r=>{
   if(!failed){failed=true;return r.fulfill({status:503,json:{error:{message:"temporary"}}})}
   const q=new URL(r.request().url()).searchParams.get("q");
   return r.fulfill({json:{data:q==="نیست"?[]:["/media/reused.png"]}});
 });
 await page.route("**/media/reused.png",r=>r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="70"><rect width="100%" height="100%" fill="teal"/></svg>'}));
 await page.goto("/admin/products?area=brands");
 const library=page.locator(".brand-editor .editorial-image-picker");
 await library.getByRole("button",{name:"کتابخانه تصاویر",exact:true}).click();
 await library.getByRole("button",{name:"تلاش دوباره",exact:true}).click();
 await expect(library.locator('.editorial-image-grid button[aria-label^="انتخاب تصویر"]')).toHaveCount(1);
 await page.route("**/api/v1/admin/content/media-usage**",r=>r.fulfill({json:{data:{items:[{kind:"template-release",id:"old-release",name:"صفحه خانه"}],truncated:false}}}));
 await library.getByRole("button",{name:"محل استفاده تصویر 1",exact:true}).click();
 await expect(library.getByRole("region",{name:"محل استفاده تصویر"})).toContainText("صفحه خانه");
 expect(writes).toHaveLength(0);
 await library.getByLabel("جست‌وجوی تصویر",{exact:true}).fill("نیست");
 await expect(library.locator('.editorial-image-grid button[aria-label^="انتخاب تصویر"]')).toHaveCount(0);
 await library.getByLabel("جست‌وجوی تصویر",{exact:true}).fill("برند");
 await library.getByRole("button",{name:"انتخاب تصویر 1",exact:true}).click();
 expect(writes).toHaveLength(0);
 await page.getByRole("button",{name:"ذخیره تغییرات برند",exact:true}).click();
 await expect.poll(()=>brand.logo_url).toBe("/media/reused.png");
 await page.getByRole("button",{name:"دسته‌بندی‌ها",exact:true}).click();
 const categoryLibrary=page.locator(".category-editor .editorial-image-picker");
 await categoryLibrary.getByRole("button",{name:"کتابخانه تصاویر",exact:true}).click();
 await categoryLibrary.getByRole("button",{name:"انتخاب تصویر 1",exact:true}).click();
 expect(writes).toHaveLength(1);
 await page.getByRole("button",{name:"ذخیره تغییرات",exact:true}).click();
 await expect.poll(()=>cat.image_url).toBe("/media/reused.png");
 await verifyViewport(page);
 await categoryLibrary.getByRole("button",{name:"کتابخانه تصاویر",exact:true}).click();
 await categoryLibrary.getByLabel("جست‌وجوی تصویر",{exact:true}).scrollIntoViewIfNeeded();
 await expect(categoryLibrary.getByLabel("جست‌وجوی تصویر",{exact:true})).toBeInViewport();
 await expect(categoryLibrary.locator('.editorial-image-grid button[aria-label^="انتخاب تصویر"]')).toHaveCount(1);
 await categoryLibrary.screenshot({path:info.outputPath("shared-library.png")});
});
