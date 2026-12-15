import { expect, test, type Page } from "@playwright/test";

async function setup(page: Page, baseURL: string) {
  const product = { id: "v1", product_id: "p1", name: "جاروبرقی آزمایشی", sku: "V15-TEST", state: "active", is_active: true, price_rial: 1000, on_hand: 8, reserved: 1, image_url: "" };
  const views = [{ id: "view1", name: "فعال‌های دایسون", filters: { q: "دایسون", state: "active", category: "c1" } }];
  const writes: Array<{ path: string; body: Record<string, unknown> }> = [];
  await page.context().addCookies([{ name: "commerce_access", value: "fixture", url: baseURL }]);
  await page.route("**/api/v1/admin/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1/admin", "");
    const body = request.method() === "POST" ? request.postDataJSON() : {};
    if (request.method() === "POST") writes.push({ path, body });
    let data: unknown = [];
    if (path === "/permissions") data = ["catalog.read", "catalog.write", "orders.read", "analytics.read", "settings.write"];
    if (path === "/orders") data = { items: [{ id: "o1", number: 101, status: "processing", payment_status: "succeeded", total_rial: 1000, customer_name: "مشتری نمونه", customer_phone: "+989121234567", created_at: "2026-11-27T08:00:00Z" }], total: 1, limit: 20, offset: 0 };
    if (path === "/orders/o1") data = { id: "o1", number: 101, status: "processing", payment_status: "succeeded", total_rial: 1000, wallet_rial: 0, subtotal_rial: 1000, shipping_rial: 0, discount_rial: 0, customer_name: "مشتری نمونه", customer_phone: "+989121234567", shipments: [], payments: [], refunds: [], history: [], customer_note: "قبل از ارسال تماس بگیرید", shipping_method: "پست", address: { recipient_name: "گیرنده نمونه", phone: "+989121234567", province: "تهران", city: "تهران", address: "خیابان آزمایشی، پلاک ۱۰", postal_code: "1234567890" }, items: [{ id: "oi1", product_name: product.name, variant_title: "آبی", sku: product.sku, quantity: 2 }] };
    if (path === "/analytics") data = { received_rial: 0, refunded_rial: 0, net_received_rial: 0, period_days: 30, summary: { orders: 0, units: 0, revenue_rial: 0, average_order_rial: null }, daily: [], order_statuses: [], top_products: [], operations: { oldest_pending_seconds: 0, failed_outbox: 1, pending_outbox: 1, stale_payments: 0, audit_last_24_hours: 0 } };
    if (path === "/catalog/activity") data = { queries: [], products: [], demand: [] };
    if (path === "/queue-counts") data = { orders: 1, inventory: 0 };
    if (path === "/operations/outbox") data = [{ id: 1, topic: "catalog.product.changed", attempts: 2, last_error: "خطای آزمایشی", created_at: "2026-11-27T08:00:00Z", available_at: "2026-11-27T08:05:00Z", running: false }];
    if (path === "/categories") data = [{ id: "c1", name: "جاروبرقی", parent_id: "" }];
    if (path === "/products") data = [product];
    if (path === "/views/products") {
      if (request.method() === "POST") {
        views.push({ id: "view2", name: body.name, filters: body.filters });
        data = { id: "view2" };
      } else data = views;
    }
    if (path === "/catalog/bulk/preview") {
      const price = Number(url.searchParams.get("price_rial"));
      data = [{ id: "v1", name: product.name, sku: product.sku, price_rial: 1000, compare_at_rial: 2000, state: "active", error: price > 2000 ? "قیمت جدید از قیمت مقایسه‌ای بیشتر است." : "" }];
    }
    if (path === "/inventory") data = { items: [], total: 0 };
    await route.fulfill({ json: { data } });
  });
  return writes;
}

test("saved filters restore through URL and reload", async ({ page, baseURL }) => {
  const writes = await setup(page, baseURL!);
  await page.goto("/admin/products");
  await page.getByRole("combobox", { name: "نماهای ذخیره‌شده" }).selectOption("view1");
  await expect(page.getByRole("textbox", { name: "جست‌وجوی نام، مدل، SKU یا بارکد" })).toHaveValue("دایسون");
  await expect(page.getByRole("combobox", { name: "فیلتر وضعیت" })).toHaveValue("active");
  await expect(page).toHaveURL(/q=/);
  await page.reload();
  await expect(page.getByRole("combobox", { name: "فیلتر وضعیت" })).toHaveValue("active");
  await expect(page.getByRole("combobox", { name: "فیلتر دسته‌بندی" })).toHaveValue("c1");
  await page.getByRole("button", { name: "ذخیره فیلترهای فعلی" }).click();
  await page.getByRole("textbox", { name: "نام نما" }).fill("فهرست روزانه");
  await page.getByRole("button", { name: "ذخیره نما", exact: true }).click();
  await expect.poll(() => writes.find(item => item.path === "/views/products")?.body.name).toBe("فهرست روزانه");
  expect(writes.find(item => item.path === "/views/products")?.body.filters).toEqual({ q: "دایسون", state: "active", category: "c1" });
});

test("bulk preview blocks invalid prices and saves only after confirmation", async ({ page, baseURL }, info) => {
  const writes = await setup(page, baseURL!);
  await page.goto("/admin/products");
  const row = page.locator("tbody tr").filter({ hasText: "V15-TEST" });
  await row.getByRole("checkbox").check();
  const price = page.getByRole("textbox", { name: "قیمت گروهی به تومان" });
  await price.fill("300");
  await page.getByRole("button", { name: "بررسی و اعمال" }).click();
  const dialog = page.getByRole("dialog", { name: "پیش‌نمایش تغییرات گروهی" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "تأیید و ثبت تغییرات" })).toBeDisabled();
  await expect(dialog.getByText("قیمت جدید از قیمت مقایسه‌ای بیشتر است.")).toBeVisible();
  expect(writes.filter(item => item.path === "/catalog/bulk")).toHaveLength(0);
  await dialog.getByRole("button", { name: "انصراف" }).click();
  await price.fill("150");
  await page.getByRole("button", { name: "بررسی و اعمال" }).click();
  await expect(dialog.getByText("۱۵۰ تومان", { exact: true })).toBeVisible();
  await page.screenshot({ path: `/tmp/dyson-bulk-preview-${info.project.name}.png` });
  await dialog.getByRole("button", { name: "تأیید و ثبت تغییرات" }).click();
  await expect.poll(() => writes.filter(item => item.path === "/catalog/bulk").length).toBe(1);
  expect(writes.find(item => item.path === "/catalog/bulk")?.body).toEqual({ ids: ["v1"], price_rial: 1500, expected: { v1: {price_rial:1000, compare_at_rial:2000, state:"active"} } });
});

test("inventory links restore search, stock filters and page", async ({ page, baseURL }) => {
  await setup(page, baseURL!);
  await page.goto("/admin/inventory?q=V15&low_stock=true&out_of_stock=true&page=2");
  await expect(page.getByRole("textbox", { name: "جست‌وجوی نام، مدل، SKU یا بارکد" })).toHaveValue("V15");
  await expect(page.getByRole("checkbox", { name: "فقط کم‌موجود" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "فقط ناموجود" })).toBeChecked();
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "فقط ناموجود" })).toBeChecked();
  await expect(page).toHaveURL(/page=2/);
});

test("selected orders produce printable pick sheets and receiver labels", async ({ page, baseURL }, info) => {
  await setup(page, baseURL!);
  await page.goto("/admin/orders?status=processing");
  await page.getByRole("checkbox", { name: "انتخاب سفارش 101", exact: true }).check();
  await page.getByRole("button", { name: "فهرست جمع‌آوری اقلام", exact: true }).click();
  const preview = page.getByRole("region", { name: "پیش‌نمایش چاپ سفارش‌ها" });
  await expect(preview.getByText("V15-TEST", { exact: true })).toBeVisible();
  await expect(preview.getByText("1234567890", { exact: true })).toBeVisible();
  await expect(preview.getByRole("button", { name: "چاپ", exact: true })).toBeEnabled();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("textbox", { name: "جست‌وجوی سفارش" })).toBeHidden();
  await expect(preview.getByText("V15-TEST", { exact: true })).toBeVisible();
  await page.pdf({ path: `/tmp/dyson-order-pick-${info.project.name}.pdf`, format: "A4" });
  await page.emulateMedia({ media: "screen" });
  await preview.getByRole("button", { name: "بستن پیش‌نمایش" }).click();
  await page.getByRole("button", { name: "برچسب گیرنده", exact: true }).click();
  await expect(preview.getByText("1234567890", { exact: true })).toBeVisible();
  await expect(preview.getByText("V15-TEST", { exact: true })).toHaveCount(0);
  await page.screenshot({ path: `/tmp/dyson-order-label-${info.project.name}.png` });
});

test("operators can inspect and retry failed events", async ({ page, baseURL }) => {
  const writes = await setup(page, baseURL!);
  await page.goto("/admin");
  await page.getByRole("button", { name: "بررسی صف رویدادها", exact: true }).click();
  const queue = page.getByRole("region", { name: "صف رویدادها", exact: true });
  await expect(queue.getByText("خطای آزمایشی", { exact: true })).toBeVisible();
  await queue.getByRole("button", { name: "تلاش مجدد", exact: true }).click();
  await expect.poll(() => writes.filter(item => item.path === "/operations/outbox/1/retry").length).toBe(1);
});

test("editor saves only changed quick fields and reuses reference data", async ({ page, baseURL }) => {
  await setup(page, baseURL!);
  const requests: string[] = [];
  const writes: Record<string, number>[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/admin/") || url.searchParams.get("group") === "product") return;
    requests.push(url.pathname);
  });
  const variant = { id: "v1", sku: "V15-TEST", title: "آبی", barcode: "", is_active: true, weight_grams: null, price_rial: 1000, compare_at_rial: null, on_hand: 10, reserved: 1, options: {} };
  const second = {...variant,id:"v2",sku:"V2",title:"سبز"};
  await page.route("**/api/v1/admin/products/p1/variants/matrix", async route=>{
    const {rows}=route.request().postDataJSON();
    expect(rows.map((row:{id:string})=>row.id)).toEqual(["v2"]);
    second.on_hand=rows[0].on_hand;
    await route.fulfill({json:{data:{}}});
  });
  await page.route("**/api/v1/admin/products/p1", route => route.fulfill({ json: { data: {
    id: "p1", slug: "test-product", name: "جاروبرقی آزمایشی", model: "", brand_id: "", primary_category_id: "", state: "draft", short_description: "", description: "", category_ids: [], media: [], attributes: [], variants: [variant,second],
    seo: { title: "", description: "", canonical_url: "", robots: "index,follow", og_image_url: "" },
  } } }));
  await page.route("**/api/v1/admin/variants/v1/quick", async route => {
    const body = route.request().postDataJSON();
    writes.push(body);
    Object.assign(variant, body);
    await route.fulfill({ json: { data: variant } });
  });
  await page.goto("/admin/products");
  await page.getByRole("button", { name: "ویرایش کامل", exact: true }).click();
  const pricing=page.locator("#admin-product-variants");
  const matrixButton=pricing.getByRole("button",{name:"رنگ، سایز و ویرایش گروهی"});
  const quickButton=pricing.getByRole("button",{name:"ویرایش سریع",exact:true});
  await expect(page.locator("#variant-matrix")).toBeHidden();
  await expect(pricing.getByRole("heading",{name:"قیمت و موجودی"})).toHaveCount(1);
  const quick = page.locator(".product-quick-stock form").first();
  await expect(pricing.locator(".product-quick-stock form")).toHaveCount(1);
  const selector=pricing.getByRole("combobox",{name:"انتخاب مدل"});
  await quick.getByRole("spinbutton").fill("99");
  await expect(selector).toBeDisabled();
  await expect(matrixButton).toBeDisabled();
  await quick.getByRole("button",{name:"لغو ویرایش"}).click();
  await expect(quick.getByRole("spinbutton")).toHaveValue("10");
  await expect(quick.getByRole("button", { name: "ذخیره قیمت و موجودی" })).toBeVisible();
  const referenceCount = () => requests.filter(path => /\/(brands|categories|attributes)$/.test(path)).length;
  const baseline = referenceCount();
  const listBaseline = requests.filter(path => path === "/api/v1/admin/products").length;
  const warranty = page.locator("#service-info input[name=provider]");
  const pending = page.locator(".product-pending");
  await page.route("**/api/v1/admin/products/p1/service-info", route => route.fulfill({json:{data:{}}}));
  await warranty.fill("گارانتی آزمایشی");
  variant.on_hand = 8;
  await quick.getByRole("textbox", { name: "قیمت فروش به تومان" }).fill("150");
  await quick.getByRole("button", { name: "ذخیره قیمت و موجودی" }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toEqual({ price_rial: 1500 });
  await expect(quick.getByRole("spinbutton")).toHaveValue("8");
  await expect(pending.getByRole("button")).toHaveCount(1);
  await pending.getByRole("button",{name:"گارانتی و نصب"}).click();
  await expect(warranty).toHaveValue("گارانتی آزمایشی");
  let warned = false;
  page.once("dialog", async dialog => { warned = dialog.type() === "confirm"; await dialog.dismiss(); });
  await page.getByRole("button", { name:"بازگشت به محصولات", exact:true }).click();
  expect(warned).toBe(true);
  await expect(warranty).toHaveValue("گارانتی آزمایشی");
  await page.getByRole("button",{name:"ذخیره اطلاعات خدمات محصول"}).click();
  await expect(pending).toHaveCount(0);
  await matrixButton.click();
  const matrix = page.locator("#variant-matrix");
  await expect(matrix).toBeVisible();
  await expect(quick).toHaveCount(0);
  await matrix.getByLabel("موجودی آبی").fill("12");
  await expect(pending).toContainText("جدول تنوع‌ها");
  await expect(quickButton).toBeDisabled();
  await matrix.getByRole("checkbox",{name:"آبی",exact:true}).uncheck();
  await matrix.getByRole("checkbox",{name:"سبز",exact:true}).check();
  await matrix.getByLabel("موجودی هر مدل").fill("۱۷");
  await expect(matrix.getByRole("button",{name:/ذخیره .* ردیف/})).toBeDisabled();
  await matrix.getByRole("button",{name:/اعمال روی/}).click();
  await matrix.getByRole("button",{name:/ذخیره .* ردیف/}).click();
  await expect(matrix).toContainText("تغییرات ردیف‌های دیگر");
  await expect(matrix.getByLabel("موجودی آبی")).toHaveValue("12");
  expect(second.on_hand).toBe(17);
  page.once("dialog", dialog=>dialog.accept());
  await matrix.getByRole("button",{name:"لغو تغییرات جدول"}).click();
  await expect(matrix.getByLabel("موجودی آبی")).toHaveValue("8");
  await expect(pending).toHaveCount(0);
  await pricing.getByRole("button",{name:"جزئیات و افزودن مدل"}).click();
  await expect(matrix).toBeHidden();
  await pricing.locator(".admin-variant-card summary").first().click();
  await pricing.locator("input[name=sku]").first().fill("UNSAVED");
  await expect(quickButton).toBeDisabled();
  page.once("dialog", dialog=>dialog.accept());
  await pricing.getByRole("button",{name:"لغو ویرایش مدل‌ها"}).click();
  await quickButton.click();
  await selector.selectOption("v2");
  await expect(quick.getByRole("spinbutton")).toHaveValue("17");
  await selector.selectOption("v1");
  await expect(quick.getByRole("spinbutton")).toHaveValue("8");
  await expect.poll(()=>pricing.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await pricing.screenshot({scale:"css",path:"/tmp/price-"+test.info().project.name+".png"});
  expect(referenceCount()).toBe(baseline);
  expect(requests.filter(path => path === "/api/v1/admin/products").length).toBe(listBaseline);
  await page.evaluate(() => window.scrollTo({top:0,behavior:"instant"}));
  await page.screenshot({path:"/tmp/dyson-editor-top.png"});
  await page.getByRole("button", { name: "بازگشت به محصولات", exact: true }).click();
  await expect(page.locator(".admin-product-table")).toBeVisible();
  await expect.poll(() => requests.filter(path => path === "/api/v1/admin/products").length).toBe(listBaseline + 1);
});

test("direct order links keep the drawer while restoring filters", async ({ page, baseURL }) => {
  await setup(page, baseURL!);
  await page.goto("/admin/orders?order=o1&status=processing&q=101");
  await expect(page.getByRole("dialog", { name: "پرونده سفارش" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "جست‌وجوی سفارش" })).toHaveValue("101");
});

test("order tools follow the panel layout and reveal print actions after selection", async ({ page, baseURL }, info) => {
  await setup(page, baseURL!);
  if (info.project.name === "chromium") await page.setViewportSize({ width: 1897, height: 1000 });
  await page.route(/\/api\/v1\/admin\/orders\?/, route => route.fulfill({ json: { data: {
    items: [4, 3, 2, 1].map(number => ({ id: `order-${number}`, number, status: number === 3 ? "paid" : "cancelled", payment_status: number === 3 ? "succeeded" : "cancelled", total_rial: 290000000, customer_name: number === 3 ? "اکرم نیک‌رفتار" : "", customer_phone: "+989056610140", created_at: "2026-11-27T08:00:00Z" })),
    total: 4, limit: 20, offset: 0,
  } } }));
  await page.goto("/admin/orders");
  await expect(page.locator(".orders-workspace tbody tr")).toHaveCount(4);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(page.locator("#orders h1")).toHaveCount(1);
  await expect(page.locator(".admin-saved-views")).toHaveCount(0);
  await page.getByLabel("وضعیت سفارش",{exact:true}).selectOption("paid");
  await expect(page.locator(".admin-saved-views > button")).toBeVisible();
  const geometry = await page.evaluate(() => {
    const heading = document.querySelector("#orders h1")!.getBoundingClientRect();
    const topbar = document.querySelector(".admin-topbar")!.getBoundingClientRect();
    const panel = document.querySelector(".orders-workspace .inventory-register")!.getBoundingClientRect();
    const tools = document.querySelector(".admin-order-tools")!.getBoundingClientRect();
    const save = document.querySelector(".admin-saved-views > button")!;
    const button = getComputedStyle(save);
    return { headingTop: heading.top, barBottom: topbar.bottom, panelLeft: panel.left, panelRight: panel.right, toolsLeft: tools.left, toolsRight: tools.right, border: button.borderTopStyle, height: save.getBoundingClientRect().height, overflow: document.documentElement.scrollWidth - innerWidth };
  });
  expect(geometry.headingTop).toBeGreaterThanOrEqual(geometry.barBottom);
  expect(geometry.toolsLeft).toBeGreaterThanOrEqual(geometry.panelLeft);
  expect(geometry.toolsRight).toBeLessThanOrEqual(geometry.panelRight);
  expect(geometry.border).toBe("solid");
  expect(geometry.height).toBeGreaterThanOrEqual(36);
  expect(geometry.overflow).toBeLessThanOrEqual(1);
  await page.getByLabel("وضعیت سفارش",{exact:true}).selectOption("");
  await expect(page.locator(".admin-order-preparation")).toHaveCount(0);
  await page.screenshot({ path: `/tmp/dyson-orders-fixed-${info.project.name}.png`, fullPage: true });
  await page.getByRole("checkbox", { name: "انتخاب سفارش 4", exact: true }).check();
  await expect(page.locator(".admin-order-preparation")).toBeVisible();
  await expect(page.getByRole("button", { name: "فهرست جمع‌آوری اقلام", exact: true })).toBeVisible();
  await page.screenshot({ path: `/tmp/dyson-orders-selected-${info.project.name}.png`, fullPage: true });
});

for(const count of [0,1]){
  test("pricing opens the relevant form with "+count+" models",async({page,baseURL})=>{
    await setup(page,baseURL!);
    const variant={id:"v1",title:"معمولی",sku:"S1",is_active:true,price_rial:10000,on_hand:4,reserved:0,options:{}};
    await page.route("**/api/v1/admin/products/p1",route=>route.fulfill({json:{data:{
      id:"p1",slug:"single",name:"نمونه",model:"",brand_id:"",primary_category_id:"",state:"draft",
      category_ids:[],media:[],attributes:[],description:"",short_description:"",variants:count?[variant]:[],
      seo:{title:"",description:"",canonical_url:"",robots:"index,follow",og_image_url:""},
    }}}));
    await page.goto("/admin/products");
    await page.getByRole("button",{name:"ویرایش کامل",exact:true}).click();
    const pricing=page.locator("#admin-product-variants");
    await expect(pricing).toBeVisible();
    await expect(pricing.getByRole("combobox",{name:"انتخاب مدل"})).toHaveCount(0);
    await expect(pricing.locator("#variant-matrix")).toBeHidden();
    if(count){
      await expect(pricing.locator(".product-quick-stock form")).toBeVisible();
      await expect(pricing.getByRole("spinbutton")).toHaveValue("4");
      await expect(pricing.getByRole("button",{name:"ذخیره قیمت و موجودی"})).toBeDisabled();
    }else{
      await expect(pricing.locator("#variant-new input[name=sku]")).toBeVisible();
      await expect(pricing.getByRole("button",{name:"ویرایش سریع"})).toHaveCount(0);
    }
  });
}

test("product references in editor survive conflicts and save only on explicit submit",async({page,baseURL})=>{
  await setup(page,baseURL!);
  const patches:Record<string,string>[]=[];
  const item={id:"p1",slug:"single",name:"نمونه",model:"",brand_id:"",primary_category_id:"",state:"draft",
    category_ids:[],media:[],attributes:[],description:"",short_description:"",variants:[],
    seo:{title:"",description:"",canonical_url:"",robots:"index,follow",og_image_url:""}};
  await page.route("**/api/v1/admin/products/p1",route=>{
    if(route.request().method()==="PATCH"){
      patches.push(route.request().postDataJSON());
      Object.assign(item,patches[0]);
    }
    return route.fulfill({json:{data:item}});
  });
  await page.route("**/admin/brands",route=>{
    if(route.request().method()==="GET")return route.fulfill({json:{data:[]}});
    const body=route.request().postDataJSON();
    if(body.slug!=="brand-two")return route.fulfill({status:409,json:{error:{message:"تکراری"}}});
    return route.fulfill({json:{data:{id:"b1",...body}}});
  });
  await page.goto("/admin/products");
  await page.getByRole("button",{name:"ویرایش کامل",exact:true}).click();
  const dialog=page.getByRole("dialog");
  await page.getByRole("button",{name:"جست‌وجو یا افزودن دسته"}).click();
  await dialog.getByRole("button",{name:"جاروبرقی"}).click();
  await expect(page.locator("select[name=primary_category_id]")).toHaveValue("c1");
  await page.getByRole("button",{name:"جست‌وجو یا افزودن برند"}).click();
  await dialog.getByLabel("نام برند").fill("برند دوم");
  const add=dialog.getByRole("button",{name:"افزودن و انتخاب برند"});
  await add.click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByLabel("نام برند")).toHaveValue("برند دوم");
  await dialog.getByLabel("شناسهٔ انگلیسی").fill("brand-two");
  await add.click();
  await expect(page.locator("select[name=brand_id]")).toHaveValue("b1");
  expect(patches).toHaveLength(0);
  await page.getByRole("button",{name:"ذخیره",exact:true}).click();
  await expect.poll(()=>patches).toEqual([expect.objectContaining({primary_category_id:"c1",brand_id:"b1"})]);
});

test("موجودی رهگیری‌شده و فارسی در جدول مدل‌ها",async({page,baseURL},info)=>{
  await setup(page,baseURL!);
  const base={sku:"V15-TEST",barcode:"",is_active:true,weight_grams:null,price_rial:1000,compare_at_rial:null,on_hand:10,reserved:2,options:{}};
  const variants=[{...base,id:"v1",title:"سریالی",tracking_mode:"serial"},{...base,id:"v2",sku:"V2",title:"معمولی",tracking_mode:"none"}];
  await page.route("**/api/v1/admin/products/p1",route=>route.fulfill({json:{data:{
    id:"p1",slug:"test-product",name:"محصول",model:"",brand_id:"",primary_category_id:"",state:"draft",short_description:"",description:"",category_ids:[],media:[],attributes:[],variants,
    seo:{title:"",description:"",canonical_url:"",robots:"index,follow",og_image_url:""}
  }}}));
  const writes:unknown[]=[];
  await page.route("**/api/v1/admin/products/p1/variants/matrix",async route=>{
    writes.push(route.request().postDataJSON().rows);
    await route.fulfill({json:{data:{}}});
  });
  await page.goto("/admin/products");
  await page.getByRole("button",{name:"ویرایش کامل",exact:true}).click();
  const quick=page.locator(".product-quick-stock");
  await expect(quick.getByRole("link",{name:"مدیریت سریال‌ها"})).toBeVisible();
  await expect(quick.getByRole("spinbutton")).toHaveCount(0);
  await page.getByRole("button",{name:"رنگ، سایز و ویرایش گروهی"}).click();
  const matrix=page.locator("#variant-matrix");
  await matrix.getByLabel("انتخاب همه").check();
  await matrix.getByLabel("موجودی هر مدل").fill("۵");
  await expect(matrix.getByRole("button",{name:/اعمال روی/})).toBeDisabled();
  await matrix.getByLabel("موجودی هر مدل").fill("");
  await matrix.getByLabel("قیمت سریالی").fill("۱٬۲۳۴٫۵");
  const count=matrix.getByLabel("موجودی معمولی");
  const save=matrix.getByRole("button",{name:/ذخیره .* ردیف/});
  await count.fill("");
  await expect(save).toBeDisabled();
  await count.fill("۱");
  await expect(save).toBeDisabled();
  await count.fill("۷");
  await save.scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath("managed-models.png")});
  await save.click();
  await expect.poll(()=>writes.length).toBe(1);
  expect(writes[0]).toMatchObject([{id:"v1",price_rial:12345,on_hand:10},{id:"v2",price_rial:1000,on_hand:7}]);
  expect(writes[0]).not.toEqual(expect.arrayContaining([expect.objectContaining({priceText:expect.anything()})]));
});

test("inventory never presents stale results after failure and recovers in place",async({page,baseURL})=>{
 await setup(page,baseURL!);
 let fail=false;
 await page.route(/\/api\/v1\/admin\/inventory\?/,r=>{
   if(fail)return r.fulfill({status:503,json:{error:{message:"دریافت موجودی ممکن نیست"}}});
   return r.fulfill({json:{data:{items:[{variant_id:"v1",product_name:"کالای قابل بررسی",variant_title:"آبی",sku:"V15",on_hand:8,reserved:1,available:7,tracking_mode:"none",weighted:false}],total:1}}});
 });
 await page.goto("/admin/inventory");
 await expect(page.locator("tbody tr")).toHaveCount(1);
 fail=true;
 await page.getByRole("checkbox",{name:"فقط ناموجود",exact:true}).check();
 await expect(page.locator(".inventory-feedback[role=alert]")).toBeVisible();
 await expect(page.locator("tbody tr")).toHaveCount(0);
 await expect(page.locator(".inventory-summary strong").first()).toHaveText("—");
 fail=false;
 await page.getByRole("button",{name:"تلاش دوباره",exact:true}).click();
 await expect(page.locator("tbody tr")).toHaveCount(1);
 await page.getByRole("button",{name:"پاک‌کردن فیلترها",exact:true}).click();
 await expect(page.getByRole("checkbox",{name:"فقط ناموجود",exact:true})).not.toBeChecked();
 await expect(page).not.toHaveURL(/out_of_stock=true/);
});

test("order filters can be reset and preparation shortcut can be deselected",async({page,baseURL})=>{
 await setup(page,baseURL!);
 await page.goto("/admin/orders?status=processing&payment_status=succeeded&q=test&page=2");
 const clear=page.getByRole("button",{name:"پاک‌کردن فیلترها",exact:true});
 await clear.click();
 await expect(page.getByRole("textbox",{name:"جست‌وجوی سفارش"})).toHaveValue("");
 await expect(page.getByLabel("وضعیت سفارش",{exact:true})).toHaveValue("");
 await expect(page.getByLabel("وضعیت پرداخت",{exact:true})).toHaveValue("");
 await expect(page).not.toHaveURL(/status=|q=test|page=2/);
 const queue=page.getByRole("button",{name:"سفارش‌های در حال آماده‌سازی",exact:true});
 await queue.click();
 await expect(queue).toHaveAttribute("aria-pressed","true");
 await queue.click();
 await expect(queue).toHaveAttribute("aria-pressed","false");
 await expect(page.getByLabel("وضعیت سفارش",{exact:true})).toHaveValue("");
});
