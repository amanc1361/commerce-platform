import {expect,test,type Page} from "@playwright/test";

async function setup(page:Page,baseURL:string,section:string,permissions:string[],responses:Record<string,unknown>){
  const writes:{path:string;body:unknown}[]=[];
  await page.context().addCookies([{name:"commerce_access",value:"fixture",url:baseURL}]);
  await page.route("**/api/v1/**",async route=>{
    const req=route.request();
    const path=new URL(req.url()).pathname.replace("/api/v1/admin/","");
    if(["PUT","POST"].includes(req.method()))writes.push({path,body:req.postDataJSON()});
    await route.fulfill({json:{data:path==="permissions"?permissions:responses[path]??[]}});
  });
  await page.goto("/admin/"+section);
  return writes;
}

test("تومان در ویرایش تخفیف و تغییر نوع",async({page,baseURL})=>{
  const writes=await setup(page,baseURL!,"promotions",["promotions.read","promotions.write"],{
    promotions:[{id:"p",code:"SAVE",name:"خرید",kind:"fixed",value:"50001.00",min_subtotal_rial:100002,max_discount_rial:60003,
      starts_at:"2026-01-01T00:00:00Z",ends_at:"2027-01-01T00:00:00Z",is_active:true,stackable:true,product_ids:[],category_ids:[],redemptions:0}]
  });
  await page.locator(".promotion-list button").click();
  const form=page.locator("#promotion-editor");
  const save=form.getByRole("button",{name:"ذخیره تغییرات"});
  await expect(form.getByLabel("مبلغ تخفیف")).toHaveValue("۵٬۰۰۰٫۱");
  await form.getByLabel("مبلغ تخفیف").fill("۲٫۰۲");
  await expect(save).toBeDisabled();
  await form.getByLabel("مبلغ تخفیف").fill("۴٬۰۰۰٫۵");
  await save.click();
  await expect.poll(()=>writes.length).toBe(1);
  expect(writes[0]).toMatchObject({path:"promotions/p",body:{value:"40005",min_subtotal_rial:100002,max_discount_rial:60003,stackable:true}});
  await expect(form).toBeHidden();
  await page.locator(".promotion-list button").click();
  await form.getByLabel("نوع").selectOption("percent");
  await expect(form.getByLabel("درصد تخفیف")).toHaveValue("");
  await form.getByLabel("درصد تخفیف").fill("۱۰۱");
  await expect(save).toBeDisabled();
  await form.getByLabel("درصد تخفیف").fill("۱۲٫۲۵");
  await form.getByLabel("سقف تخفیف").fill("");
  await save.click();
  await expect.poll(()=>writes.length).toBe(2);
  expect(writes[1].body).toMatchObject({value:"12.25",max_discount_rial:null});
});

test("تومان در موجودی وزنی بدون گرد کردن",async({page,baseURL},info)=>{
  const writes=await setup(page,baseURL!,"inventory",["catalog.read","catalog.write"],{
    inventory:{items:[{variant_id:"v",product_name:"چای",sku:"TEA",variant_title:"بسته",weighted:true,tracking_mode:"none",on_hand:4,reserved:0,available:4}],total:1},
    "inventory/v/bulk":{grams:1000,reserved:0,step:250,price:25001}
  });
  await page.getByRole("button",{name:/جزئیات موجودی چای/}).click();
  const price=page.getByLabel("قیمت فروش هر کیلو به تومان");
  await expect(price).toHaveValue("۱۰٬۰۰۰٫۴");
  await expect(page.locator("form.inventory-adjust")).toHaveCount(1);
  await price.fill("۱۰۰٫۱");
  const save=page.getByRole("button",{name:"ثبت تنظیمات وزنی"});
  await expect(save).toBeDisabled();
  await price.fill("۱۰۰٫۴");
  await expect(page.getByText(/قیمت هر بستهٔ/)).toContainText("۲۵٫۱ تومان");
  await save.scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath("weighted.png")});
  await save.click();
  await expect.poll(()=>writes.length).toBe(1);
  expect(writes[0].body).toEqual({step:250,price_per_kg:1004,grams:1000,previous:1000,previous_price:25001});
});

test("تومان در کیف پول",async({page,baseURL})=>{
  const writes=await setup(page,baseURL!,"customers",["customers.read","wallet.write"],{
    customers:[{id:"c",first_name:"آزمایشی",orders:1}],
    "customers/c/history":[{id:"o",number:1,created_at:"2026-01-01",status:"paid",total_rial:4567,returns:0}],
    "customers/c/summary":{count:1,gross:1234,net:1234,refunds:0},
    "customers/c/wallet":{enabled:true,balance:1234,entries:[]}
  });
  await page.locator(".operator-customer").click();
  await expect(page.locator("tbody")).toContainText("۴۵۶٫۷ تومان");
  const amount=page.getByLabel("افزایش اعتبار به تومان");
  await amount.fill("۲٬۰۰۰٫۵");
  await page.getByLabel("دلیل واریز").fill("آزمون");
  await page.getByRole("button",{name:"ثبت اعتبار"}).click();
  await expect.poll(()=>writes.length).toBe(1);
  expect(writes[0].body).toMatchObject({amount:20005});
  await expect(amount).toHaveValue("");
});

test("تومان در بازپرداخت با کسر مبلغ در انتظار",async({page,baseURL})=>{
  const item={id:"r",order_number:1,created_at:"2026-01-01",status:"received",items:[],max_refundable_rial:50001,
    refunds:[{id:"a",amount_rial:10000,status:"pending"},{id:"b",amount_rial:10000,status:"succeeded"}]};
  const writes=await setup(page,baseURL!,"returns",["returns.read","refunds.write"],{
    returns:{items:[item],total:1},"returns/r/refunds":item
  });
  await page.locator(".return-admin-list button").first().click();
  const amount=page.getByLabel("مبلغ بازپرداخت به تومان");
  await expect(amount).toHaveValue("۳٬۰۰۰٫۱");
  await amount.fill("۳۰۰۰٫۲");
  const save=page.getByRole("button",{name:"ثبت بازپرداخت"});
  await save.click();
  await expect(amount).toHaveAttribute("aria-invalid","true");
  expect(writes).toHaveLength(0);
  await amount.fill("۳۰۰۰٫۱");
  await page.locator('[name="reference"]').fill("REF-100");
  await save.click();
  await expect.poll(()=>writes.length).toBe(1);
  expect(writes[0].body).toMatchObject({amount_rial:30001});
});

test("موجودی وزنی با دسترسی مشاهده",async({page,baseURL})=>{
  const writes=await setup(page,baseURL!,"inventory",["catalog.read"],{
    inventory:{items:[{variant_id:"v",product_name:"چای",sku:"TEA",variant_title:"بسته",weighted:true,tracking_mode:"none",on_hand:4,reserved:0,available:4}],total:1},
    "inventory/v/bulk":{grams:1000,reserved:0,step:250,price:25001}
  });
  await expect(page.locator(".inventory-summary strong")).toHaveText(["۱","۰","۰"]);
  await page.getByRole("button",{name:/جزئیات موجودی چای/}).click();
  await expect(page.getByText(/کل مخزن/)).toContainText("۲٬۵۰۰٫۱ تومان");
  await expect(page.locator("form.inventory-adjust")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("مدیریت مخزن از ردیف محصول وزنی",async({page,baseURL})=>{
  const product={id:"v",product_id:"p",sku:"TEA-250",name:"چای",state:"active",is_active:true,weighted:true,tracking_mode:"none",price_rial:251,on_hand:4,reserved:0};
  const writes=await setup(page,baseURL!,"products",["catalog.read","catalog.write"],{
    products:[product],
    inventory:{items:[{...product,variant_id:"v",product_name:"چای",variant_title:"بسته",available:4}],total:1},
    "inventory/v/bulk":{grams:1000,reserved:0,step:250,price:251}
  });
  const row=page.locator("tbody tr").filter({hasText:"TEA-250"});
  await expect(row.getByRole("spinbutton")).toHaveCount(0);
  await row.getByRole("link",{name:"مدیریت وزن مخزن"}).click();
  await expect(page.getByLabel("قیمت فروش هر کیلو به تومان")).toHaveValue("۱۰۰٫۴");
  await expect(page.getByLabel("جست‌وجوی نام، مدل، SKU یا بارکد")).toHaveValue("TEA-250");
  expect(writes).toEqual([]);
});

const ordinary={variant_id:"v",product_name:"دستگاه",sku:"SN",variant_title:"ساده",weighted:false,tracking_mode:"none",on_hand:2,reserved:0,available:2};
test("شناسایی موجودی قبلی بدون افزایش تعداد",async({page,baseURL},info)=>{
  const writes=await setup(page,baseURL!,"inventory",["catalog.read","catalog.write"],{
    inventory:{items:[ordinary],total:1},"inventory/v/codes":{mode:"none",rows:[]}
  });
  await page.getByRole("button",{name:/جزئیات موجودی دستگاه/}).click();
  await page.getByLabel("عملیات انبار").selectOption("trace");
  await expect(page.getByLabel("نوع تغییر")).toHaveCount(0);
  const serials=page.getByLabel(/شماره سریال‌ها/);
  const submit=page.getByRole("button",{name:"ثبت شناسه‌های موجودی فعلی"});
  await serials.fill("S1");
  page.once("dialog",dialog=>dialog.dismiss());
  await page.getByRole("button",{name:"بستن جزئیات"}).click();
  await expect(serials).toHaveValue("S1");
  await expect(submit).toBeDisabled();
  await serials.fill("S1\n S1");
  await expect(page.getByText("شناسهٔ تکراری را حذف کنید.")).toBeVisible();
  await expect(submit).toBeDisabled();
  await serials.fill("S1\nS2");
  await submit.scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath("serials.png")});
  await submit.click();
  await expect.poll(()=>writes.length).toBe(1);
  expect(writes[0]).toMatchObject({path:"inventory/v/receipts",body:{existing:true,quantity:2,mode:"serial",codes:["S1","S2"]}});
});

test("کاهش موجودی با رعایت رزرو",async({page,baseURL})=>{
  const writes=await setup(page,baseURL!,"inventory",["catalog.read","catalog.write"],{
    inventory:{items:[{...ordinary,reserved:1,available:1}],total:1},"inventory/v/codes":{mode:"none",rows:[]},
    "inventory/v/adjustments":{...ordinary,on_hand:1,reserved:1,available:0}
  });
  await page.getByRole("button",{name:/جزئیات موجودی دستگاه/}).click();
  await page.getByLabel("نوع تغییر").selectOption("remove");
  await page.getByLabel("دلیل اصلاح").fill("خرابی");
  await page.getByLabel("تعداد تغییر").fill("۲");
  const submit=page.getByRole("button",{name:"ثبت تغییر موجودی"});
  await expect(submit).toBeDisabled();
  await page.getByLabel("تعداد تغییر").fill("۱");
  await expect(page.getByText("موجودی از ۲ به ۱ عدد می‌رسد.")).toBeVisible();
  await submit.click();
  await expect.poll(()=>writes.length).toBe(1);
  expect(writes[0].body).toEqual({delta:-1,reason:"خرابی",previous_stock:2});
});

test("رسید سری ساخت برای کالای رهگیری‌شده",async({page,baseURL})=>{
  const writes=await setup(page,baseURL!,"inventory",["catalog.read","catalog.write"],{
    inventory:{items:[{...ordinary,tracking_mode:"lot"}],total:1},"inventory/v/codes":{mode:"lot",rows:[]}
  });
  await page.getByRole("button",{name:/جزئیات موجودی دستگاه/}).click();
  await expect(page.getByLabel("نوع تغییر")).toHaveCount(0);
  await page.getByLabel("کد سری ساخت").fill("LOT-A");
  await page.getByLabel("تاریخ انقضا (میلادی)").fill("2035-02-01");
  await page.getByLabel("تعداد دریافتی").fill("۱۲");
  await page.getByRole("button",{name:"ثبت رسید"}).click();
  await expect.poll(()=>writes.length).toBe(1);
  expect(writes[0].body).toEqual({mode:"lot",quantity:12,codes:["LOT-A"],expires:"2035-02-01",existing:false});
});

test("تعارض قیمت وزنی و دریافت مجدد قبل از ثبت",async({page,baseURL})=>{
  const submitted:number[]=[];
  let price=25001;
  await setup(page,baseURL!,"inventory",["catalog.read","catalog.write"],{
    inventory:{items:[{...ordinary,weighted:true}],total:1}
  });
  await page.route("**/api/v1/admin/inventory/v/bulk",async route=>{
    const req=route.request();
    if(req.method()==="PUT"){
      submitted.push(req.postDataJSON().previous_price);
      if(submitted.length===1){
        price=30000;
        await route.fulfill({status:409,json:{error:{message:"قیمت تغییر کرد."}}});
        return;
      }
    }
    await route.fulfill({json:{data:{grams:1000,step:250,reserved:0,price}}});
  });
  await page.getByRole("button",{name:/جزئیات موجودی دستگاه/}).click();
  const field=page.getByLabel("قیمت فروش هر کیلو به تومان");
  await field.fill("۱۱۰۰۰");
  const submit=page.getByRole("button",{name:"ثبت تنظیمات وزنی"});
  await submit.click();
  const reload=page.getByRole("button",{name:"دریافت قیمت و موجودی جدید"});
  await expect(reload).toBeVisible();
  await expect(submit).toBeDisabled();
  page.once("dialog",dialog=>dialog.dismiss());
  await reload.click();
  await expect(field).toHaveValue("۱۱٬۰۰۰");
  page.once("dialog",dialog=>dialog.accept());
  await reload.click();
  await expect(field).toHaveValue("۱۲٬۰۰۰");
  await field.fill("۱۳۰۰۰");
  await submit.click();
  await expect.poll(()=>submitted).toEqual([25001,30000]);
});
