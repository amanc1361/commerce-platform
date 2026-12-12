import { test, expect } from "@playwright/test";

// Run only against an isolated, disposable empty devbox, never a real store.
test.skip(!process.env.DEVBOX_ADMIN_PASSWORD, "requires an isolated empty devbox");

test("gallery selection, edits and deletion wait for the top Save and can be discarded", async ({ page, baseURL }, info) => {
  test.setTimeout(120000);
  await page.goto("/admin-login");
  await page.getByLabel("نام کاربری", { exact: true }).fill("devbox-admin");
  await page.getByLabel("رمز عبور", { exact: true }).fill(process.env.DEVBOX_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "ورود به پنل", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  const created = await page.request.post(`${baseURL}/api/v1/admin/products`, { data: { name: "Gallery verification", sku: `GALLERY-${Date.now()}`, slug: `gallery-${Date.now()}-${info.project.name}` } });
  expect(created.status(), await created.text()).toBe(201);
  const product = (await created.json()).data;
  const detail = async () => (await (await page.request.get(`${baseURL}/api/v1/admin/products/${product.id}`)).json()).data;
  const mutations: string[] = [];
  page.on("request", request => { if (request.url().includes("/media") && !["GET", "HEAD", "OPTIONS"].includes(request.method())) mutations.push(request.method()); });
  await page.goto(`/admin/products?entry=${product.id}`);
  const bar = page.locator(".product-save-bar");
  const input = page.getByLabel("انتخاب تصاویر محصول", { exact: true });
  const image = { name: "gallery-verification.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0Z8AAAAASUVORK5CYII=", "base64") };
  await input.setInputFiles(image);
  await expect(bar).toBeVisible();
  await expect(page.locator(".admin-media-list article")).toHaveCount(1);
  expect(mutations).toEqual([]);
  expect((await detail()).media).toHaveLength(0);
  await page.screenshot({path:info.outputPath("pending-gallery.png"),fullPage:false});
  page.once("dialog", dialog => dialog.accept());
  await bar.getByRole("button", { name: "لغو تغییرات", exact: true }).click();
  await expect(bar).toBeHidden();
  await expect(page.locator(".admin-media-list article")).toHaveCount(0);
  expect(mutations).toEqual([]);

  await input.setInputFiles(image);
  await expect(bar).toBeVisible();
  await page.locator(".admin-media-edit summary").click();
  await page.getByLabel("متن جایگزین تصویر", { exact: true }).fill("Description staged before upload");
  expect(mutations).toEqual([]);
  await bar.getByRole("button", { name: "ذخیره", exact: true }).click();
  await expect(bar).toBeHidden();
  const saved = (await detail()).media;
  expect(saved).toHaveLength(1);
  expect(saved[0].alt).toBe("Description staged before upload");
  expect(saved[0].is_primary).toBe(true);
  expect(mutations).toEqual(["POST", "PUT"]);

  // A second image, primary selection and ordering are also only local drafts.
  await input.setInputFiles({ ...image, name: "second-gallery-image.png" });
  await expect(page.locator(".admin-media-list article")).toHaveCount(2);
  expect(mutations).toHaveLength(2);
  const second = page.locator(".admin-media-list article").nth(1);
  await second.getByRole("button", { name: "انتخاب اصلی", exact: true }).click();
  await second.getByRole("button", { name: "انتقال به جایگاه قبل", exact: true }).click();
  expect((await detail()).media).toHaveLength(1);
  expect(mutations).toHaveLength(2);
  await bar.getByRole("button", { name: "ذخیره", exact: true }).click();
  await expect(bar).toBeHidden();
  const twoImages = (await detail()).media;
  expect(twoImages).toHaveLength(2);
  expect(twoImages[0].is_primary).toBe(true);
  expect(twoImages[0].position).toBe(0);
  expect(twoImages[1].id).toBe(saved[0].id);
  page.once("dialog", dialog => dialog.accept());
  await page.locator(".admin-media-list article").first().getByRole("button", { name: "حذف تصویر", exact: true }).click();
  expect((await detail()).media).toHaveLength(2);
  await bar.getByRole("button", { name: "ذخیره", exact: true }).click();
  await expect(bar).toBeHidden();
  expect((await detail()).media).toEqual(saved);
  const savedMutations = mutations.length;

  await page.locator(".admin-media-edit summary").click();
  await page.getByLabel("متن جایگزین تصویر", { exact: true }).fill("Unsaved description");
  await expect(bar).toBeVisible();
  expect((await detail()).media[0].alt).toBe(saved[0].alt);
  expect(mutations).toHaveLength(savedMutations);
  // An external edit must produce a conflict and retain the user's pending edit.
  const external = saved.map((item: typeof saved[number]) => ({ ...item, alt: "External edit" }));
  const changed = await page.request.put(`${baseURL}/api/v1/admin/products/${product.id}/media`, { data: { base: saved, items: external } });
  expect(changed.status(), await changed.text()).toBe(200);
  await bar.getByRole("button", { name: "ذخیره", exact: true }).click();
  await expect(page.locator(".product-notice")).toContainText("گالری در جای دیگری تغییر کرده");
  await expect(bar).toBeVisible();
  expect((await detail()).media[0].alt).toBe("External edit");
  await expect(page.getByLabel("متن جایگزین تصویر", { exact: true })).toHaveValue("Unsaved description");
  page.once("dialog", dialog => dialog.accept());
  await bar.getByRole("button", { name: "لغو تغییرات", exact: true }).click();
  await expect(page.getByLabel("متن جایگزین تصویر", { exact: true })).toHaveValue("External edit");

  // A database error after earlier updates must roll back the entire gallery.
  const before = (await detail()).media;
  const invalid = [{ ...before[0], alt: "Must roll back" }, { ...before[0], id: "", is_primary: false, alt: "invalid\u0000text" }];
  const failed = await page.request.put(`${baseURL}/api/v1/admin/products/${product.id}/media`, { data: { base: before, items: invalid } });
  expect(failed.status()).toBeGreaterThanOrEqual(400);
  expect((await detail()).media).toEqual(before);

  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "حذف تصویر", exact: true }).click();
  await expect(bar).toBeVisible();
  expect((await detail()).media).toHaveLength(1);
  await bar.getByRole("button", { name: "ذخیره", exact: true }).click();
  await expect(bar).toBeHidden();
  expect((await detail()).media).toHaveLength(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});
