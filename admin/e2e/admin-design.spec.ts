import { expect, test, type Page } from "@playwright/test";

const product = { id: "v1", product_id: "p1", name: "جاروبرقی نمونه", sku: "DY-V15-001", state: "active", is_active: true, price_rial: 1250000, on_hand: 4, reserved: 1 };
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
  await page.route("**/api/v1/admin/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1/admin", "");
    const method = request.method();
    const body = method !== "GET" && method !== "DELETE" && path !== "/content/media" ? request.postDataJSON() : {};
    if (method !== "GET") writes.push({ method, path, body });
    let data: unknown = [];
    if (path === "/permissions") data = ["catalog.read", "catalog.write", "content.read", "content.write", "analytics.read", "orders.read", "customers.read", "imports.read"];
    if (path === "/analytics") data = summary;
    if (path === "/categories") data = [category];
    if (path === "/products") {
      data = method === "POST" ? { id: "p2" } :
        url.searchParams.get("offset") === "50" ? [{ ...product, name: "کالای صفحه دوم" }] :
        Array.from({ length: 51 }, (_, index) => index === 0 ? product : { ...product, id: `v${index + 1}`, name: `محصول ${index}`, sku: `SKU-${index}`, state: "draft" });
    }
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

test("Periwinkle Mist previews, persists after publishing, and can be switched back", async ({ page, baseURL }) => {
  const warmOlive = ["#F6E6CD", "#494F1F", "#485110", "#6B6A27", "#F2E1C7", "#443425", "#857D4F"];
  const periwinkle = [
    "#EDF1F8", "#263A4A", "#4C668A", "#637BA9", "#ECF3FB", "#26364C",
    "#8296BB", "#E4EBF5", "#414F78", "#B8C8DD", "#ECF3FB", "#E7EDFA",
    "#B8C8DD", "#283B59", "#4C668A", "#FFFFFF", "#3F5778",
  ];
  let saved = warmOlive;
  await page.context().addCookies([{ name: "commerce_access", value: "fixture", url: baseURL }]);
  await page.route("**/api/v1/admin/permissions", route => route.fulfill({ json: { data: ["settings.write"] } }));
  await page.route("**/api/v1/storefront-palette", route => route.fulfill({ json: { data: saved } }));
  await page.route("**/api/v1/admin/storefront-palette", async route => {
    expect(route.request().method()).toBe("PUT");
    saved = route.request().postDataJSON().colors;
    await route.fulfill({ json: { data: saved } });
  });

  await page.goto("/admin/appearance");
  const mist = page.getByRole("button", { name: "Periwinkle Mist", exact: true });
  const olive = page.getByRole("button", { name: "زیتونی گرم", exact: true });
  const publish = page.getByRole("button", { name: "انتشار پالت در سایت" });
  const preview = page.locator(".palette-preview");
  await expect(olive).toHaveAttribute("aria-pressed", "true");
  await mist.click();
  await expect(mist).toHaveAttribute("aria-pressed", "true");
  await expect(preview).toHaveAttribute("data-palette", "periwinkle-mist");
  await expect(preview.locator(".palette-preview-cart")).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(preview.locator(".palette-preview-stock")).toHaveCSS("background-color", "rgb(184, 200, 221)");
  await expect(preview.locator(".palette-preview-stock")).toHaveCSS("color", "rgb(40, 59, 89)");
  expect(saved).toEqual(warmOlive);

  await Promise.all([page.waitForEvent("load"), publish.click()]);
  expect(saved).toEqual(periwinkle);
  await expect(mist).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(mist).toHaveAttribute("aria-pressed", "true");
  await expect(preview).toHaveAttribute("data-palette", "periwinkle-mist");

  await page.getByLabel("پس‌زمینه برچسب موجود").fill("#aaccbb");
  await expect(preview.locator(".palette-preview-stock")).toHaveCSS("background-color", "rgb(170, 204, 187)");
  await Promise.all([page.waitForEvent("load"), publish.click()]);
  await expect(page.getByLabel("پس‌زمینه برچسب موجود")).toHaveValue("#aaccbb");
  await expect(preview).toHaveAttribute("data-palette", "periwinkle-mist");

  await olive.click();
  await expect(preview).not.toHaveAttribute("data-palette", "periwinkle-mist");
  await Promise.all([page.waitForEvent("load"), publish.click()]);
  expect(saved).toEqual(warmOlive);
  await expect(olive).toHaveAttribute("aria-pressed", "true");
});

for (const width of [1440, 1024, 390]) {
  test(`پنل در عرض ${width} بدون سرریز صفحه نمایش داده می‌شود`, async ({ page, baseURL }, info) => {
    await fixture(page, baseURL);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/admin");
    await expect(page.getByRole("img", { name: "قیمت ثبت نشده" })).toBeVisible();
    await verifyViewport(page);
    await page.screenshot({ path: info.outputPath("dashboard.png") });
    if (width === 390) {
      await page.getByRole("button", { name: "باز کردن فهرست مدیریت" }).click();
      const sidebar = page.locator(".admin-sidebar");
      await expect(sidebar).toHaveClass(/is-open/);
      await expect.poll(async () => {
        const bounds = await sidebar.boundingBox();
        return bounds ? Math.round(bounds.x + bounds.width) : 0;
      }).toBe(width);
      await page.keyboard.press("Escape");
      await expect(sidebar).not.toHaveClass(/is-open/);
    }
    await page.goto("/admin/products");
    await expect(page.locator("bdi").filter({ hasText: "DY-V15-001" })).toHaveAttribute("dir", "ltr");
    await verifyViewport(page);
    await page.screenshot({ path: info.outputPath("products.png") });
    const search = page.getByRole("textbox", { name: "جست‌وجوی نام یا SKU" });
    await search.focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("combobox", { name: "فیلتر وضعیت" })).toBeFocused();
    await page.getByRole("button", { name: "محصول جدید", exact: true }).click();
    await expect(page.getByRole("heading", { name: "افزودن محصول", exact: true })).toBeVisible();
    await verifyViewport(page);
    await page.screenshot({ path: info.outputPath("create.png") });
    await page.goto("/admin/content");
    await expect(page.getByRole("heading", { name: "اسلاید اولیه" })).toBeVisible();
    await verifyViewport(page);
    await page.screenshot({ path: info.outputPath("content.png") });
  });
}

test("جست‌وجو، فیلتر، صفحه‌بندی و ذخیره قیمت خام", async ({ page, baseURL }) => {
  const writes = await fixture(page, baseURL);
  await page.goto("/admin/products");
  const search = page.getByRole("textbox", { name: "جست‌وجوی نام یا SKU" });
  await search.fill("DY-V15");
  const row = page.getByRole("row").filter({ hasText: "DY-V15-001" });
  await expect(row).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(row.getByRole("textbox", { name: "قیمت به ریال" })).toHaveValue("۱٬۲۵۰٬۰۰۰");
  await row.getByRole("textbox", { name: "قیمت به ریال" }).fill("۲٬۳۰۰٬۰۰۰");
  await row.getByRole("button", { name: "ذخیره سریع" }).click();
  await expect.poll(() => writes.find(item => item.path === "/variants/v1")?.body.price_rial).toBe(2300000);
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
  await page.getByRole("button", { name: "ذخیره تغییرات" }).click();
  await expect(page.locator(".hero-admin-list").getByText("اسلاید ویرایش‌شده")).toBeVisible();
  await page.getByRole("button", { name: "اسلاید جدید", exact: true }).click();
  await page.getByLabel("عنوان اصلی").fill("اسلاید تازه");
  await page.getByLabel("توضیح تصویر").fill("تصویر نمونه");
  await page.locator('.hero-admin input[type="file"]').first().setInputFiles({ name: "sample.png", mimeType: "image/png", buffer: Buffer.from("fixture") });
  await page.locator(".hero-category-picker").getByRole("checkbox").first().check();
  await page.getByRole("button", { name: "ذخیره و انتشار ویترین" }).click();
  await expect(page.locator(".hero-admin-list").getByText("اسلاید تازه")).toBeVisible();
  page.once("dialog", dialog => void dialog.accept());
  await page.locator(".hero-admin-list article").filter({ hasText: "اسلاید ویرایش‌شده" }).getByRole("button", { name: "حذف" }).click();
  await expect(page.locator(".hero-admin-list").getByText("اسلاید ویرایش‌شده")).toHaveCount(0);
});
