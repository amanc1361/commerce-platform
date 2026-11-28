import { expect, test, type Page } from "@playwright/test";

const id = "11111111-1111-4111-8111-111111111111";
const variant = "22222222-2222-4222-8222-222222222222";
const token = "sample-payment-token";
const product = { id: variant, product_id: "p1", name: "جاروبرقی دایسون V15", title: "آبی", sku: "DY-V15-BLUE", price_rial: 10000000, is_active: true, on_hand: 4, reserved: 1 };
const summary = () => ({
  id, number: 105, status: "pending_payment", subtotal_rial: 20000000, shipping_rial: 50000, discount_rial: 50000, total_rial: 20000000,
  expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(), can_pay: true,
  items: [{ id: "i1", product_name: product.name, variant_title: "آبی", sku: product.sku, quantity: 2, unit_price_rial: 10000000, line_total_rial: 20000000 }],
});

async function adminFixture(page: Page, baseURL: string, write = true) {
  const submissions: Array<{ body: Record<string, unknown>; key: string | undefined }> = [];
  await page.context().addCookies([{ name: "commerce_access", value: "fixture", url: baseURL }]);
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    let data: unknown = [];
    if (path === "/admin/permissions") data = write ? ["orders.read", "orders.write"] : ["orders.read"];
    if (path === "/admin/orders") {
      data = { items: [], total: 0, limit: 20, offset: 0 };
      if (request.method() === "POST") {
        submissions.push({ body: request.postDataJSON(), key: request.headers()["idempotency-key"] });
        data = { order: summary(), payment_link: `${baseURL}/pay-order/${id}/${token}` };
      }
    }
    if (path === "/admin/order-products") data = Array.from({ length: 25 }, (_, index) => ({ ...product, id: index === 0 ? variant : `variant-${index}`, name: index === 0 ? product.name : `جاروبرقی بوش مدل BGS41POW1 با توان بالا و مخزن قابل شست‌وشو ${index}`, sku: index === 0 ? product.sku : `WC-3751-${index}` }));
    if (path === "/shipping-methods") data = [{ code: "standard", title: "پست", description: "", price_rial: 100000 }];
    if (path === `/admin/orders/${id}/payment-link`) data = { order: summary(), payment_link: `${baseURL}/pay-order/${id}/${token}` };
    if (path === `/admin/orders/${id}`) data = { ...summary(), is_manual: true, payment_status: "", wallet_rial: 0, customer_name: "مشتری نمونه", customer_phone: "+989121234567", customer_note: "", payments: [], shipments: [], history: [], refunds: [], address: { recipient_name: "گیرنده نمونه", phone: "+989121234567", province: "تهران", city: "تهران", address: "خیابان آزمایشی پلاک ۱۰", postal_code: "1234567890" } };
    await route.fulfill({ json: { data } });
  });
  return submissions;
}

test("operator creates an order, copies its link and reopens it from the order", async ({ page, baseURL }, info) => {
  const submissions = await adminFixture(page, baseURL!);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/admin/orders");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: "ثبت سفارش", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "ثبت سفارش توسط مدیر" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("نام گیرنده", { exact: true }).fill("گیرنده آزمایشی");
  await dialog.getByLabel("موبایل مشتری", { exact: true }).fill("۰۹۱۲۳۴۵۶۷۸۹");
  await dialog.getByLabel("استان", { exact: true }).fill("تهران");
  await dialog.getByLabel("شهر", { exact: true }).fill("تهران");
  await dialog.getByLabel("نشانی", { exact: true }).fill("خیابان آزمایشی پلاک ۱۰");
  await dialog.getByLabel("کد پستی", { exact: true }).fill("۱۲۳۴۵۶۷۸۹۰");
  await page.screenshot({ path: `/tmp/dyson-manual-order-customer-${info.project.name}.png` });
  await dialog.getByRole("button", { name: "ادامه و انتخاب کالا", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "افزودن", exact: true })).toHaveCount(4);
  await dialog.getByRole("button", { name: "کالاهای بعدی", exact: true }).click();
  await expect(dialog.getByText(product.name, { exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "کالاهای قبلی", exact: true }).click();
  await dialog.getByRole("button", { name: "افزودن", exact: true }).first().click();
  await dialog.locator(".manual-order-lines").getByRole("spinbutton").fill("2");
  await dialog.locator(".manual-order-body").evaluate(element => { element.scrollTop = 0; });
  await page.screenshot({ path: `/tmp/dyson-manual-order-form-${info.project.name}.png` });
  await dialog.getByRole("button", { name: "ادامه و تنظیم ارسال", exact: true }).click();
  await dialog.getByRole("combobox", { name: "روش ارسال", exact: true }).selectOption("standard");
  await dialog.locator("label").filter({ hasText: "هزینه ارسال" }).getByRole("textbox").fill("50000");
  await dialog.locator("label").filter({ hasText: "تخفیف سفارش" }).getByRole("textbox").fill("50000");
  await dialog.getByRole("button", { name: "ثبت سفارش و ساخت لینک پرداخت", exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `/tmp/dyson-manual-order-totals-${info.project.name}.png` });
  await expect(dialog.getByRole("heading", { name: "ثبت سفارش توسط مدیر", exact: true })).toBeInViewport();
  await expect(dialog.getByRole("button", { name: "بستن ثبت سفارش", exact: true })).toBeInViewport();
  await dialog.locator(".manual-order-body").evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect(dialog.getByRole("heading", { name: "ثبت سفارش توسط مدیر", exact: true })).toBeInViewport();
  await expect(dialog.getByRole("button", { name: "ثبت سفارش و ساخت لینک پرداخت", exact: true })).toBeInViewport();
  const overflow = await dialog.evaluate(element => element.scrollWidth - element.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await dialog.getByRole("button", { name: "ثبت سفارش و ساخت لینک پرداخت", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "لینک پرداخت سفارش ۱۰۵" })).toBeVisible();
  expect(submissions).toHaveLength(1);
  expect(submissions[0].key).toBeTruthy();
  expect(submissions[0].body).toMatchObject({ phone: "09123456789", items: [{ variant_id: variant, quantity: 2 }], shipping_method: "standard", shipping_rial: 50000, discount_rial: 50000 });
  await dialog.getByRole("button", { name: "کپی لینک پرداخت", exact: true }).click();
  await expect(dialog.getByRole("status")).toHaveText("لینک پرداخت کپی شد.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${baseURL}/pay-order/${id}/${token}`);
  await page.screenshot({ path: `/tmp/dyson-manual-order-link-${info.project.name}.png` });
  await dialog.getByRole("button", { name: "مشاهده سفارش", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "پرونده سفارش" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "پرونده سفارش" }).getByLabel("لینک پرداخت", { exact: true })).toHaveValue(`${baseURL}/pay-order/${id}/${token}`);
});

test("order readers do not get the create action", async ({ page, baseURL }) => {
  await adminFixture(page, baseURL!, false);
  await page.goto("/admin/orders");
  await expect(page.getByRole("heading", { name: "فهرست سفارش‌ها", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "ثبت سفارش", exact: true })).toHaveCount(0);
});

test("customer can open and pay the link without signing in", async ({ page, baseURL }, info) => {
  test.skip(!process.env.E2E_STOREFRONT_URL, "requires separate storefront URL");
  const attempts: string[] = [];
  await page.route("**/api/v1/order-payment-links/**", async route => {
    if (route.request().method() === "POST") {
      attempts.push(route.request().headers()["idempotency-key"]);
      await route.fulfill({ json: { data: { payment_url: `${baseURL}/test-payment-gateway` } } });
    } else await route.fulfill({ json: { data: summary() } });
  });
  await page.route("**/test-payment-gateway", route => route.fulfill({ contentType: "text/html", body: "<h1>Test payment gateway</h1>" }));
  await page.goto(`${process.env.E2E_STOREFRONT_URL||baseURL}/pay-order/${id}/${token}`);
  await expect(page.getByRole("heading", { name: "پرداخت سفارش", exact: true })).toBeVisible();
  await expect(page.getByText(product.name, { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: `/tmp/dyson-manual-payment-${info.project.name}.png`, fullPage: true });
  expect(await page.locator('meta[name="referrer"]').getAttribute("content")).toBe("no-referrer");
  await page.getByRole("button", { name: /^پرداخت / }).click();
  await expect(page).toHaveURL(/test-payment-gateway$/);
  expect(attempts).toHaveLength(1);
  expect(attempts[0]).toBeTruthy();
});

test("expired and paid links cannot start another payment", async ({ page, baseURL }) => {
  test.skip(!process.env.E2E_STOREFRONT_URL, "requires separate storefront URL");
  let paid = false;
  let posts = 0;
  await page.route("**/api/v1/order-payment-links/**", async route => {
    if (route.request().method() === "POST") posts++;
    await route.fulfill({ json: { data: { ...summary(), can_pay: false, status: paid ? "paid" : "pending_payment", expires_at: new Date(Date.now() - 10000).toISOString() } } });
  });
  await page.goto(`${process.env.E2E_STOREFRONT_URL||baseURL}/pay-order/${id}/${token}`);
  await expect(page.getByRole("heading", { name: "مهلت پرداخت پایان یافته است", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^پرداخت / })).toHaveCount(0);
  paid = true;
  await page.reload();
  await expect(page.getByRole("heading", { name: "پرداخت با موفقیت ثبت شد", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^پرداخت / })).toHaveCount(0);
  expect(posts).toBe(0);
});
