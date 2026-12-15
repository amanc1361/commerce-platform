// Uses the disposable worker fixture. Creates and archives test products only.
import fs from "node:fs";
import path from "node:path";
import {spawn} from "node:child_process";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const {chromium,expect}=createRequire(process.cwd()+"/admin/package.json")("@playwright/test");
const dir="/tmp/commerce-worker33";
assert.equal(JSON.parse(fs.readFileSync(dir+"/fixture.json","utf8")).purpose,"disposable worker release acceptance");
const env=Object.fromEntries(fs.readFileSync(dir+"/store.env","utf8").trim().split("\n").map(l=>l.split(/=(.*)/s).slice(0,2)));
const server=spawn(process.execPath,[path.resolve("admin/.next/standalone/server.js")],{env:{...process.env,PORT:"46001",HOSTNAME:"127.0.0.1",INTERNAL_API_URL:"http://127.0.0.1:46000/api/v1",ADMIN_STOREFRONT_URL:"http://localhost:46002"},stdio:["ignore",fs.openSync(dir+"/catalog-admin.log","a"),"inherit"]});
const browser=await chromium.launch({executablePath:"/opt/google/chrome/chrome"});
const page=await browser.newPage({viewport:{width:1440,height:1000}});
page.setDefaultTimeout(15000);
async function api(route,data,method=data?"POST":"GET"){
 const r=await page.request.fetch("http://127.0.0.1:46001/api/v1"+route,{method,data});
 const body=await r.json();assert(r.ok(),route+" "+r.status()+" "+JSON.stringify(body.error));
 return body.data;
}
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64");
const cases=[
 {preset:"clothes",name:"پیراهن پذیرش",slug:"shirt",codes:["fabric","length-cm"],values:{"جنس پارچه":"پنبه","قد لباس (سانتی‌متر)":"۷۲٫۵"},rows:4},
 {preset:"appliances",name:"جاروبرقی پذیرش",slug:"vacuum",codes:["power-w","rechargeable"],values:{"توان مصرفی (وات)":"۱۲۳۴٫۵","قابل شارژ":"false"},rows:1},
 {preset:"books",name:"کتاب پذیرش",slug:"book",codes:["author","isbn"],values:{"نویسنده":"نویسنده آزمایشی","شابک":"9780000000001"},rows:1},
];
const suffix=Date.now().toString(36);
try{
 await expect.poll(async()=>{try{return (await page.request.get("http://127.0.0.1:46001/admin-login")).status()}catch{return 0}},{timeout:20000}).toBe(200);
 await api("/auth/password",{username:"devbox-admin",password:env.ADMIN_PASSWORD});
 for(const [name,options] of [["رنگ",["قرمز","آبی"]],["سایز",["M","L"]]]){
   const attrs=await api("/admin/attributes");
   let axis=attrs.find(a=>a.is_variant_axis&&a.name===name);
   if(!axis){const made=await api("/admin/attributes",{name,code:"axis-"+suffix+"-"+(name==="رنگ"?"color":"size"),data_type:"option",is_variant_axis:true});axis={id:made.id,options:[]};}
   for(const label of options)if(!axis.options.some(o=>o.label===label))await api("/admin/attributes/"+axis.id+"/options",{label,value:label});
 }
 for(const item of cases){
   const cat=await api("/admin/categories",{name:item.name,slug:item.slug+"-"+suffix});
   await api("/admin/categories/"+cat.id+"/presets",{preset:item.preset,codes:item.codes});
   await page.goto("http://127.0.0.1:46001/admin/products?area=create");
   const form=page.locator("#product-create-form");
   let name=item.name+" "+suffix;
   await form.locator('[name="name"]').fill(name);
   await form.locator('[name="category_id"]').selectOption(cat.id);
   await expect(form.getByRole("heading",{name:"مشخصات این دسته",exact:true})).toBeVisible();
   for(const [label,value] of Object.entries(item.values)){
     const control=form.getByLabel(label,{exact:true});
     if(value==="false")await form.getByRole("combobox",{name:label,exact:true}).selectOption(value);else await control.fill(value);
   }
   await form.locator('[contenteditable="true"]').fill("توضیحات واقعی آزمایش پذیرش "+item.name);
   await form.locator('[name="short_description"]').fill("معرفی کوتاه "+item.name);
   await form.getByLabel("انتخاب تصاویر محصول").setInputFiles({name:"product.png",mimeType:"image/png",buffer:png});
   if(item.rows>1){
     await form.getByLabel("این محصول چند رنگ، سایز یا مدل دارد").check();
     const matrix=form.locator("#variant-matrix");
     for(const [axis,labels] of [["رنگ",["قرمز","آبی"]],["سایز",["M","L"]]]){
       await matrix.getByText("افزودن نوع تنوع",{exact:false}).click();
       await matrix.getByRole("button",{name:axis,exact:true}).click();
       for(const label of labels){
         await matrix.getByPlaceholder("مثلاً مشکی یا ۲۵۶ گیگ").fill(label);
         await matrix.getByRole("button",{name:label,exact:true}).click();
       }
     }
     await matrix.getByLabel("قیمت مشترک (تومان)").fill("۱۲۳۴٫۵");
     await matrix.getByLabel("موجودی هر مدل",{exact:true}).fill("۳");
     await matrix.getByRole("button",{name:/اعمال روی/}).click();
   }else{
     await form.getByLabel("قیمت فروش به تومان",{exact:true}).fill("۱۲۳۴٫۵");
     await form.locator('[name="on_hand"]').fill("3");
   }
   const posted=page.waitForResponse(r=>r.url().endsWith("/api/v1/admin/products")&&r.request().method()==="POST");
   await page.getByRole("button",{name:"ذخیره",exact:true}).click();
   const response=await posted;assert.equal(response.status(),201,await response.text());
   const id=(await response.json()).data.id;
   await expect(page.getByRole("heading",{name,exact:true})).toBeVisible();
   let product=await api("/admin/products/"+id);
   assert.equal(product.variants.length,item.rows);
   assert(product.variants.every(v=>v.price_rial===12345&&v.on_hand===3));
   assert.equal(product.media.length,1);
   const rules=await api("/admin/categories/"+cat.id+"/attributes");
   const fields=(await api("/admin/attributes")).filter(f=>rules.some(rule=>rule.attribute_id===f.id));
   for(const [label,value] of Object.entries(item.values)){
     const field=fields.find(f=>label.startsWith(f.name));
     const stored=product.attributes.find(a=>a.attribute_id===field.id);
     assert(stored,JSON.stringify(product.attributes));
     if(value==="false")assert.equal(stored.bool_value,false);
     else if(field.data_type==="number")assert.equal(stored.number_value,item.preset==="clothes"?72.5:1234.5);
     else assert.equal(stored.text_value,value);
   }
   await page.goto("http://127.0.0.1:46001/admin/products?entry="+id);
   await expect(page.getByRole("heading",{name,exact:true})).toBeVisible();
   await page.getByLabel("وضعیت انتشار",{exact:true}).selectOption("active");
   await page.getByRole("button",{name:"ذخیره",exact:true}).click();
   await expect.poll(async()=>(await api("/admin/products/"+id)).state).toBe("active");
   const customer=await browser.newPage();
   await customer.goto("http://localhost:46002/product/"+product.slug);
   await expect(customer.getByRole("heading",{name,exact:true})).toBeVisible();
   const productImage=customer.locator('.sf-product-main img').first();
   await expect(productImage).toBeVisible();
   await productImage.evaluate(image=>image.decode());
   await customer.screenshot({path:dir+"/industry-"+item.slug+".png",fullPage:true});
   await customer.close();
   const expectedAttributes=structuredClone(product.attributes);
   name+=" ویرایش‌شده";
   await page.locator('#admin-product-info [name="name"]').fill(name);
   await page.getByRole("button",{name:"ذخیره",exact:true}).click();
   await expect.poll(async()=>(await api("/admin/products/"+id)).name).toBe(name);
   const edited=await api("/admin/products/"+id);
   assert.deepEqual(edited.attributes,expectedAttributes);
   assert(edited.variants.every(v=>v.price_rial===12345&&v.on_hand===3));
   await page.setViewportSize({width:390,height:844});
   await page.reload();
   await expect(page.getByRole("heading",{name,exact:true})).toBeVisible();
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await page.screenshot({path:dir+"/industry-editor-"+item.slug+".png"});
   await page.setViewportSize({width:1440,height:1000});
   await page.getByLabel("وضعیت انتشار",{exact:true}).selectOption("archived");
   await page.getByRole("button",{name:"ذخیره",exact:true}).click();
   await expect.poll(async()=>(await api("/admin/products/"+id)).state).toBe("archived");
   assert.equal((await page.request.get("http://localhost:46002/api/v1/products/"+product.slug)).status(),404);
   await page.getByLabel("وضعیت انتشار",{exact:true}).selectOption("active");
   await page.getByRole("button",{name:"ذخیره",exact:true}).click();
   await expect.poll(async()=>(await api("/admin/products/"+id)).state).toBe("active");
   product=await api("/admin/products/"+id);
   assert.equal(product.variants.length,item.rows);assert.equal(product.media.length,1);
   assert.deepEqual(product.attributes,expectedAttributes);
   console.log("PASS "+item.preset+" UI create/reopen/publish/archive/restore, "+item.rows+" models, decimal toman, attributes, image, real storefront");
 }
}catch(e){
 await page.screenshot({path:dir+"/catalog-failure.png",fullPage:true}).catch(()=>{});
 console.error((await page.locator("body").innerText().catch(()=>"")).slice(-1200));throw e;
}finally{await browser.close();server.kill()}
