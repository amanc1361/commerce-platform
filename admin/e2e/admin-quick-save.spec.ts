import { expect, test } from "@playwright/test";

test("price-only saves preserve stock and selected rows", async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: "commerce_access", value: "fixture", url: baseURL! }]);
  let product = { id: "v1", product_id: "p1", name: "کالای آزمایشی", sku: "SKU-1", state: "active", is_active: true, price_rial: 1000, on_hand: 10, reserved: 0, image_url: "" };
  const writes: Record<string, number>[] = [];
  await page.route("**/api/v1/admin/**", async route => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = [];
    if (path.endsWith("/permissions")) data = ["catalog.read", "catalog.write"];
    if (path.endsWith("/products")) data = [product];
    if (path.endsWith("/quick")) {
      const body = route.request().postDataJSON();
      writes.push(body);
      product = { ...product, ...body };
      data = product;
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/admin/products");
  const row = page.locator("tbody tr").filter({ hasText: "SKU-1" });
  await expect(row).toBeVisible();
  const stock=row.getByRole("spinbutton",{name:"موجودی"});
  const price=row.getByLabel("قیمت به تومان");
  const save=row.getByRole("button",{name:"ذخیره سریع"});
  await expect(save).toBeDisabled();
  await stock.fill("");
  await expect(save).toBeDisabled();
  await expect(page.getByLabel("فیلتر وضعیت")).toBeDisabled();
  await row.getByText("لغو تغییر").click();
  await expect(stock).toHaveValue("10");
  await price.fill("");
  await expect(save).toBeDisabled();
  await row.getByText("لغو تغییر").click();
  await expect(price).toHaveValue("۱۰۰");
  await expect(page.getByLabel("فیلتر وضعیت")).toBeEnabled();
  expect(writes).toEqual([]);
  await row.getByRole("checkbox").check();
  product = { ...product, on_hand: 8 };
  await row.getByRole("textbox", { name: "قیمت به تومان" }).fill("200");
  await row.getByRole("button", { name: "ذخیره سریع" }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toEqual({ price_rial: 2000 });
  await expect(row.getByRole("spinbutton", { name: "موجودی" })).toHaveValue("8");
  await expect(row.getByRole("checkbox")).toBeChecked();
  await row.getByRole("spinbutton", { name: "موجودی" }).fill("7");
  await row.getByRole("button", { name: "ذخیره سریع" }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]).toEqual({ on_hand: 7, previous_stock: 8 });
});

test("changing the report period keeps queue counts without refetching", async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: "commerce_access", value: "fixture", url: baseURL! }]);
  let countRequests = 0;
  let reportRequests = 0;
  await page.route("**/api/v1/admin/**", async route => {
    const url = new URL(route.request().url());
    let data: unknown = [];
    if (url.pathname.endsWith("/permissions")) data = ["analytics.read", "orders.read", "catalog.read"];
    if (url.pathname.endsWith("/queue-counts")) {
      countRequests++;
      data = { orders: 2, inventory: 3 };
    }
    if (url.pathname.endsWith("/catalog/activity")) data = { queries: [], products: [], demand: [] };
    if (url.pathname.endsWith("/analytics")) {
      reportRequests++;
      data = { received_rial: 0, refunded_rial: 0, net_received_rial: 0, period_days: Number(url.searchParams.get("days")), summary: { orders: 0, units: 0, revenue_rial: 0, average_order_rial: null }, daily: [], order_statuses: [], top_products: [], operations: { oldest_pending_seconds: 0, failed_outbox: 0, pending_outbox: 0, stale_payments: 0, audit_last_24_hours: 0 } };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/admin");
  await expect(page.getByRole("combobox")).toHaveValue("30");
  await expect(page.getByRole("button", { name: "خروجی CSV" })).toBeEnabled();
  await expect.poll(() => countRequests).toBeGreaterThan(0);
  const initialReports = reportRequests;
  const initialCounts = countRequests;
  await page.getByRole("combobox").selectOption("7");
  await expect.poll(() => reportRequests).toBe(initialReports + 1);
  await expect(page.getByRole("button", { name: "خروجی CSV" })).toBeEnabled();
  expect(countRequests).toBe(initialCounts);
});

test("stock only preserves the last rial",async({page,baseURL})=>{
  await page.context().addCookies([{name:"commerce_access",value:"fixture",url:baseURL!}]);
  const item={id:"v1",product_id:"p",name:"کالا",sku:"A1",state:"active",is_active:true,price_rial:12345,on_hand:6,reserved:0};
  const writes:unknown[]=[];
  await page.route("**/api/v1/admin/**",async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith("/quick"))writes.push(route.request().postDataJSON());
    const data=path.endsWith("permissions")?["catalog.read","catalog.write"]:path.endsWith("products")?[item]:path.endsWith("quick")?{...item,on_hand:5}:[];
    await route.fulfill({json:{data}});
  });
  await page.goto("/admin/products");
  const row=page.locator("tbody tr").filter({hasText:"A1"});
  await expect(row.getByLabel("قیمت به تومان")).toHaveValue("۱٬۲۳۴٫۵");
  await row.getByRole("spinbutton",{name:"موجودی"}).fill("5");
  await row.getByText("ذخیره سریع").click();
  await expect.poll(()=>writes).toEqual([{on_hand:5,previous_stock:6}]);
});
