import {test,expect} from "@playwright/test";

// Only run against an isolated development stack with disposable storage.
test("بازیابی فرم و قطع پاسخ پس از ثبت واقعی محصول",async({page,baseURL},info)=>{
  test.skip(!process.env.DISPOSABLE_PRODUCT_TEST_PASSWORD||!baseURL?.startsWith("http://127.0.0.1:"),"requires disposable local stack");
  const login=await page.request.post("/api/v1/auth/password",{data:{username:"recovery-test",password:process.env.DISPOSABLE_PRODUCT_TEST_PASSWORD}});
  expect(login.status()).toBe(200);
  const title="کفش آزمایشی "+info.project.name;
  const bodies:unknown[]=[];
  const responses:{status:number;id:string}[]=[];
  await page.route("**/api/v1/admin/products",async route=>{
    if(route.request().method()!=="POST")return route.continue();
    bodies.push(route.request().postDataJSON());
    const response=await route.fetch();
    const result=await response.json();
    responses.push({status:response.status(),id:result.data?.id});
    if(responses.length===1&&response.status()===201)return route.abort("connectionreset");
    return route.fulfill({response});
  });
  await page.goto("/admin/products");
  await page.getByRole("button",{name:"محصول جدید",exact:true}).click();
  const form=page.locator("#product-create-form");
  await form.locator('[name="name"]').fill(title);
  if(info.project.name==="mobile")await form.locator(".admin-richtext-surface").fill("توضیحات آزمایشی");
  await form.getByLabel("قیمت فروش به تومان").fill("۱۲۳٫۵");
  await form.locator('[name="on_hand"]').fill("3");
  await form.getByLabel("انتخاب تصاویر محصول").setInputFiles({
    name:"shoe.png",mimeType:"image/png",
    buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64"),
  });
  await expect(form.locator(".admin-create-image-list img")).toBeVisible();
  await expect(page.getByText(/فرم در این مرورگر ذخیره شد/)).toBeVisible();
  const save=page.getByRole("button",{name:"ذخیره",exact:true});
  await save.click();
  await expect(page.getByText(/نتیجهٔ ثبت مشخص نیست/)).toBeVisible();
  page.on("dialog",dialog=>dialog.accept());
  await page.reload();
  await page.getByRole("button",{name:"ادامهٔ تکمیل فرم"}).click();
  await expect(form.locator(".admin-create-image-list img")).toBeVisible();
  await save.click();
  await expect.poll(()=>bodies.length).toBe(2);
  expect(bodies[1]).toEqual(bodies[0]);
  await expect(page.getByRole("heading",{name:title,exact:true})).toBeVisible();
  expect(responses.map(r=>r.status)).toEqual([201,200]);
  expect(responses[1].id).toBe(responses[0].id);
  const result=await page.request.get("/api/v1/admin/products/"+responses[0].id);
  expect(result.status()).toBe(200);
  const {data}=await result.json();
  expect(data.state).toBe("draft");
  expect(data.media).toHaveLength(1);
  expect(data.variants).toMatchObject([{price_rial:1235,on_hand:3}]);
});
