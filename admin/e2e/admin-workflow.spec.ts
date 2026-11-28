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
  const price = page.getByRole("textbox", { name: "قیمت گروهی به ریال" });
  await price.fill("3000");
  await page.getByRole("button", { name: "بررسی و اعمال" }).click();
  const dialog = page.getByRole("dialog", { name: "پیش‌نمایش تغییرات گروهی" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "تأیید و ثبت تغییرات" })).toBeDisabled();
  await expect(dialog.getByText("قیمت جدید از قیمت مقایسه‌ای بیشتر است.")).toBeVisible();
  expect(writes.filter(item => item.path === "/catalog/bulk")).toHaveLength(0);
  await dialog.getByRole("button", { name: "انصراف" }).click();
  await price.fill("1500");
  await page.getByRole("button", { name: "بررسی و اعمال" }).click();
  await expect(dialog.getByText("۱٬۵۰۰ ریال", { exact: true })).toBeVisible();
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
  await page.route("**/api/v1/admin/products/p1", route => route.fulfill({ json: { data: {
    id: "p1", slug: "test-product", name: "جاروبرقی آزمایشی", model: "", brand_id: "", primary_category_id: "", state: "draft", short_description: "", description: "", category_ids: [], media: [], attributes: [], variants: [variant],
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
  const quick = page.locator(".product-quick-stock");
  await expect(quick.getByRole("button", { name: "ذخیره قیمت و موجودی" })).toBeVisible();
  const referenceCount = () => requests.filter(path => /\/(brands|categories|attributes)$/.test(path)).length;
  const baseline = referenceCount();
  const listBaseline = requests.filter(path => path === "/api/v1/admin/products").length;
  variant.on_hand = 8;
  await quick.getByRole("textbox", { name: "مبلغ به ریال" }).fill("1500");
  await quick.getByRole("button", { name: "ذخیره قیمت و موجودی" }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toEqual({ price_rial: 1500 });
  await expect(quick.getByRole("spinbutton")).toHaveValue("8");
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
  const geometry = await page.evaluate(() => {
    const heading = document.querySelector(".admin-page-heading")!.getBoundingClientRect();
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
  await expect(page.locator(".admin-order-preparation")).toHaveCount(0);
  await page.screenshot({ path: `/tmp/dyson-orders-fixed-${info.project.name}.png`, fullPage: true });
  await page.getByRole("checkbox", { name: "انتخاب سفارش 4", exact: true }).check();
  await expect(page.locator(".admin-order-preparation")).toBeVisible();
  await expect(page.getByRole("button", { name: "فهرست جمع‌آوری اقلام", exact: true })).toBeVisible();
  await page.screenshot({ path: `/tmp/dyson-orders-selected-${info.project.name}.png`, fullPage: true });
});
