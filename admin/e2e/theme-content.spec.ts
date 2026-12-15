import {readFileSync} from "node:fs";
import ts from "typescript";
import {test,expect} from '@playwright/test';

test('content management preserves external theme structure',async({page,baseURL},info)=>{
 test.setTimeout(120000);
 const pageDocument={version:1,theme:'studio',theme_version:'1.0.0',seo:{title:'',description:''},sections:[{id:'intro',type:'intro',settings:{title:'عنوان فعلی',image:'{{product.image}}'}}]};
 let template={id:'template-1',kind:'page',key:'about',name:'درباره ما',document:pageDocument,revision:1,published_release_id:null};
 const writes:string[]=[];
 await page.context().addCookies([{name:'commerce_access',value:'fixture',url:baseURL!}]);
 await page.route('**/api/v1/admin/**',async route=>{
  const path=new URL(route.request().url()).pathname.replace('/api/v1/admin','');
  let data:unknown=[];
  if(path==='/permissions')data=['content.read','content.write','settings.read','settings.write'];
  if(path==='/storefront/manifest')data={sections:[{type:'intro',label:'معرفی',blocks:false,fields:[{key:'title',label:'عنوان',type:'text'},{key:'image',label:'تصویر',type:'image'}]}]};
  if(path==='/storefront/templates')data=[template];
  if(path==='/storefront/imports/status')data={online:true};
  if(path==='/storefront/templates/template-1/content'){
   writes.push(path);const body=route.request().postDataJSON();
   expect(body.document.sections.map((s:{id:string})=>s.id)).toEqual(['intro']);
   expect(body.document.sections[0].settings.image).toBe('{{product.image}}');
   template={...template,document:body.document,revision:2};data=template;
  }
  if(path==='/storefront/templates/template-1')data=template;
  await route.fulfill({json:{data}});
 });
 await page.goto('/admin/theme-content');
 await expect(page.getByRole('heading',{name:'محتوای قالب فروشگاه'})).toBeVisible();
 for(const name of ['افزودن بخش','تکثیر بخش','حذف بخش','قالب جدید','انتشار پالت در سایت']){
  await expect(page.getByRole('button',{name,exact:true})).toHaveCount(0);
 }
 await expect(page.getByRole('link',{name:'ظاهر سایت',exact:true})).toHaveCount(0);
 const sections=page.getByRole('group',{name:'نمای ویرایشگر'}).getByRole('button',{name:'بخش‌ها',exact:true});
 if(await sections.isVisible())await sections.click();
 await page.locator('.sf-builder-section-row').getByRole('button').click();
 await expect(page.getByLabel('تصویر',{exact:true})).toHaveCount(0);
 await expect(page.locator('.sf-bound-field')).toContainText('دسترسی ویرایش ندارید');
 await expect(page.locator('.sf-bound-field a')).toHaveCount(0);
 await page.getByLabel('عنوان',{exact:true}).fill('عنوان جدید');
 await page.getByRole('button',{name:'ذخیره پیش‌نویس',exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:'پیش‌نویس ذخیره شد'})).toBeVisible();
 expect(writes).toHaveLength(1);
 await page.evaluate(()=>{(document.activeElement as HTMLElement)?.blur();scrollTo({top:0,behavior:"instant"})});
 await page.screenshot({path:`/tmp/commerce-theme-content-${info.project.name}.png`,fullPage:true});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
});

test('theme import shows migration conflicts and selects new pages',async({page,baseURL},info)=>{
 test.setTimeout(120000);
 await page.context().addCookies([{name:'commerce_access',value:'fixture',url:baseURL!}]);
 let activated=false,blocked=true;
 await page.route('**/api/v1/admin/**',async route=>{
  const path=new URL(route.request().url()).pathname.replace('/api/v1/admin','');
  let data:unknown=[];
  if(path==='/permissions')data=['content.read','content.write','settings.write'];
  if(path==='/storefront/manifest')data={sections:[]};
  if(path==='/storefront/imports/status')data={online:true};
  if(path==='/storefront/imports')data=[{id:'import-1',package:{label:'قالب بیرونی',version:'2.0.0',image:'registry.example.com/shop:2.0.0',digest:'sha256:test',platform:'linux/amd64'},state:activated?'active':'ready',operation:'',message:'',preview_url:'http://localhost:3096',scope:[]}];
  if(path==='/storefront/imports/import-1/plan')data=[
   {scope:'home',name:'صفحه اصلی',required:blocked,compatible:false,new:false,message:'محتوای عنوان مقصد ندارد؛ نگاشت قالب را تکمیل کنید.'},
   {scope:'product',name:'محصول',required:true,compatible:true,new:false,message:'محتوای موجود حفظ می‌شود.'},
   {scope:'page:about',name:'درباره ما',compatible:true,new:true,message:'صفحه جدید همراه قالب ایجاد می‌شود.'},
  ];
  if(path==='/storefront/imports/import-1/activate'){
   expect(route.request().postDataJSON()).toEqual({scope:['page:about','product']});activated=true;data=true;
  }
  await route.fulfill({json:{data}});
 });
 await page.goto('/admin/theme-content');
 await page.getByText('قالب‌های فروشگاه و نصب بسته جدید',{exact:true}).click();
 await page.getByRole('button',{name:'بررسی سازگاری و انتقال محتوا',exact:true}).click();
 const report=page.getByLabel('گزارش انتقال محتوا');
 const activate=page.getByRole('button',{name:'فعال‌سازی صفحه‌های انتخاب‌شده',exact:true});
 await expect(report).toContainText('مانع فعال‌سازی');
 await page.getByRole('checkbox',{name:'درباره ما · جدید',exact:true}).check();
 await page.getByRole('checkbox',{name:'محصول',exact:true}).check();
 await expect(activate).toBeDisabled();
 await page.getByRole('checkbox',{name:'محصول',exact:true}).uncheck();
 blocked=false;
 await page.getByRole('button',{name:'بررسی سازگاری و انتقال محتوا',exact:true}).click();
 await expect(report).toContainText('نیازمند اصلاح نگاشت');
 await expect(report).toContainText('انتخاب ضروری');
 await expect(activate).toBeDisabled();
 await page.getByRole('checkbox',{name:'محصول',exact:true}).check();
 await expect(activate).toBeEnabled();
 await expect(page.getByRole('checkbox',{name:'صفحه اصلی',exact:true})).toBeDisabled();
 await page.getByRole('checkbox',{name:'درباره ما · جدید',exact:true}).check();
 await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
 await page.screenshot({path:`/tmp/commerce-migration-report-${info.project.name}.png`,fullPage:true});
 await page.getByRole('button',{name:'فعال‌سازی صفحه‌های انتخاب‌شده',exact:true}).click();
 await page.getByRole('button',{name:'تأیید',exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:/^فعال$/})).toBeVisible();
 expect(activated).toBe(true);
});

test('theme upload is explicit, validates file and explains unavailable worker',async({page,baseURL},info)=>{
 test.setTimeout(120000);
 await page.context().addCookies([{name:'commerce_access',value:'fixture',url:baseURL!}]);
 let uploaded=false;
 await page.route('**/api/v1/admin/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1/admin','');
  let data:unknown=[];
  if(path==='/permissions')data=['content.read','content.write','settings.write'];
  if(path==='/storefront/manifest')data={sections:[]};
  if(path==='/storefront/imports/status')data={online:false};
  if(path==='/storefront/imports'){
   if(req.method()==='POST'){uploaded=true;data='import-2'}
   else data=uploaded?[{id:'import-2',package:{label:'قالب فروشگاه من',version:'1.0.0'},state:'uploaded',operation:'',message:'',scope:[]}]:[];
  }
  await route.fulfill({json:{data}});
 });
 await page.goto('/admin/theme-content');
 await page.getByText('قالب‌های فروشگاه و نصب بسته جدید',{exact:true}).click();
 await expect(page.getByRole('heading',{name:'اولین قالب فروشگاه را اضافه کنید'})).toBeVisible();
 await page.getByLabel('انتخاب بسته قالب',{exact:true}).setInputFiles({name:'source.txt',mimeType:'text/plain',buffer:Buffer.from('invalid')});
 await expect(page.getByRole('alert').filter({hasText:'پسوند ZIP'})).toBeVisible();
 await expect(page.getByRole('button',{name:'ارسال بسته',exact:true})).toHaveCount(0);
 await page.getByLabel('انتخاب بسته قالب',{exact:true}).setInputFiles({name:'my-shop-1.0.0.zip',mimeType:'application/zip',buffer:Buffer.from('PK test archive')});
 expect(uploaded).toBe(false);
 await expect(page.getByText('my-shop-1.0.0.zip',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'ارسال بسته',exact:true}).click();
 await expect(page.getByRole('heading',{name:'قالب فروشگاه من',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'آماده‌سازی',exact:true})).toBeDisabled();
 await expect(page.getByText('آماده‌سازی قالب موقتاً در دسترس نیست',{exact:true})).toBeVisible();
 expect(uploaded).toBe(true);
 await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
 await page.screenshot({path:`/tmp/commerce-theme-upload-${info.project.name}.png`,fullPage:true});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
});

test('انتخاب تصویر از پیش‌نمایش و تغییر همان فیلد', async ({page,baseURL},info)=>{
  const origin=process.env.ADMIN_STOREFRONT_URL;
  test.skip(!origin,'Run with ADMIN_STOREFRONT_URL set on both the admin and test processes');
  let saved:{sections:{settings:{image:string}}[]}|undefined;
  const template={id:'home1',kind:'home',name:'خانه',revision:1,document:{version:1,theme:'studio',seo:{title:'',description:''},
    sections:[{id:'one',type:'hero',settings:{image:'/media/one.jpg'}},{id:'two',type:'hero',settings:{image:'/media/two.jpg'}}]}};
  await page.context().addCookies([{name:'commerce_access',value:'fixture',url:baseURL!}]);
  await page.route('**/api/v1/admin/**',async route=>{
    const path=new URL(route.request().url()).pathname.split('/admin/')[1];
    let data:unknown=[];
    if(path==='permissions') data=['content.read','content.write'];
    if(path==='storefront/templates')data=[template];
    if(path==='storefront/manifest')data={sections:[{type:'hero',label:'بنر',fields:[{key:'image',label:'عکس بنر',type:'image'}]}],manifests:[]};
    if(path==='storefront/templates/home1/preview')data={token:'fixture'};
    if(path==='storefront/templates/home1/content'){
      saved=route.request().postDataJSON().document;
      data={...template,document:saved,revision:2};
    }
    if(path==='content/media')data={url:'/media/new.jpg'};
    await route.fulfill({json:{data}});
  });
  await page.route('**/media/*.jpg',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="teal"/></svg>'}));
  // Use the inspector shipped to custom themes. Mount its effect in the isolated fixture frame.
  const inspector=ts.transpileModule(readFileSync("../packages/next-storefront/preview.tsx","utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  }).outputText;
  await page.route(origin+'/preview/**',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:
    `<section data-section-id="two"><button data-commerce-field="image"><span>عکس دوم</span></button></section>
     <script>
       const exports={};
       const require=()=>({useEffect:mount=>mount()});
       ${inspector}
       exports.CommercePreviewInspector({adminOrigin:${JSON.stringify(new URL(baseURL!).origin)}});
     </script>`}));
  await page.goto('/admin/theme-content');
  await expect(page.locator('.sf-builder-select')).toHaveCount(2);
  const tabs=page.getByRole('group',{name:'نمای ویرایشگر'});
  if(await tabs.isVisible())await tabs.getByText('بخش‌ها').click();
  await expect(page.locator('.sf-builder-select img')).toHaveCount(2);
  await expect(page.locator('.sf-builder-select').last()).toContainText('۲ · بنر');
  await page.locator('.sf-builder-section-list').screenshot({path:info.outputPath('sections.png')});
  await page.locator('.sf-builder-toolbar').getByRole('button',{name:'پیش‌نمایش',exact:true}).click();
  const iframe = page.frameLocator('.sf-builder-canvas iframe');
  await iframe.getByText('عکس دوم').click();
  const image=page.getByLabel('بارگذاری تصویر عکس بنر',{exact:true});
  await expect(image).toBeFocused();
  await expect(page.locator('.sf-content-image-preview img')).toHaveAttribute('src','/media/two.jpg');
  await expect(page.getByLabel('نشانی عکس بنر')).toBeHidden();
  await page.screenshot({path:info.outputPath('preview.png'),fullPage:true});
  await page.locator('.sf-builder-upload input').setInputFiles({name:'new.png',mimeType:'image/png',buffer:Buffer.from('fixture')});
  await expect(page.locator('.sf-content-image-preview img')).toHaveAttribute('src','/media/new.jpg');
  await page.getByRole('button',{name:'ذخیره پیش‌نویس',exact:true}).click();
  await expect.poll(()=>saved?.sections[1].settings.image).toBe('/media/new.jpg');
  expect(saved?.sections[0].settings.image).toBe('/media/one.jpg');
});

test("تغییر نسخه قالب و بازیابی فرم پس از خطا",async({page,baseURL})=>{
  await page.context().addCookies([{name:"commerce_access",value:"fixture",url:baseURL!}]);
  let fail=true;
  await page.route("**/api/v1/admin/**",async route=>{
    const url=new URL(route.request().url());
    const path=url.pathname.split("/admin/")[1];
    let data:unknown=[];
    if(path==="permissions")data=["content.read","content.write"];
    if(path==="storefront/templates")data=["1.0.0","2.0.0"].map((version,i)=>({
      id:"page"+i,kind:"page",name:"طرح "+i,revision:1,document:{version:1,theme:"studio",theme_version:version,
        seo:{title:"",description:""},sections:["بهار","تابستان","پاییز","زمستان"].map((title,j)=>({id:"hero"+j,type:"hero",settings:{title}}))}
    }));
    if(path==="storefront/manifest"){
      const second=url.searchParams.get("version")==="2.0.0";
      if(second&&fail)return route.fulfill({status:500,json:{message:"unavailable"}});
      data={sections:[{type:"hero",label:"بنر",fields:[{key:"title",type:"text",label:second?"عنوان جدید":"عنوان قبلی"}]}]};
    }
    await route.fulfill({json:{data}});
  });
  await page.goto("/admin/theme-content");
  await expect(page.getByLabel("عنوان قبلی",{exact:true})).toBeVisible();
  await page.getByRole("combobox",{name:"صفحه",exact:true}).selectOption("page1");
  await expect(page.getByText(/اطلاعات ویرایش این قالب/)).toBeVisible();
  await expect(page.getByLabel("عنوان قبلی",{exact:true})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"انتشار",exact:true})).toBeDisabled();
  fail=false;
  await page.getByRole("button",{name:"تلاش دوباره"}).click();
  await expect(page.getByLabel("عنوان جدید",{exact:true})).toBeVisible();
  const tabs=page.getByRole("group",{name:"نمای ویرایشگر"});
  if(await tabs.isVisible())await tabs.getByText("بخش‌ها").click();
  await page.getByLabel("جست‌وجوی بخش‌ها").fill("زمستان");
  await expect(page.locator(".sf-builder-select")).toHaveCount(1);
  await page.locator(".sf-builder-select").click();
  await expect(page.getByLabel("عنوان جدید",{exact:true})).toHaveValue("زمستان");
});

test('پیش‌نمایش متصل به محصول مسیر عکس همان کالا را باز می‌کند',async({page,baseURL},info)=>{
  test.setTimeout(120000);
  await page.route('**/api/v1/categories**',route=>route.fulfill({json:{data:[]}}));
  const origin=process.env.ADMIN_STOREFRONT_URL;
  test.skip(!origin,'Requires preview origin');
  const template={id:'details',kind:'product',name:'کالا',revision:1,document:{version:1,theme:'studio',seo:{title:'',description:''},
    sections:[{id:'one',type:'hero',settings:{image:'{{product.image}}',price:'{{product.priceToman}}',logo:'{{store.logo_url}}',name:'{{store.name}}',title:'عنوان اولیه'}},{id:'main',type:'product-main',settings:{}}]}};
  await page.context().addCookies([{name:'commerce_access',value:'fixture',url:baseURL!}]);
  await page.route('**/api/v1/admin/**',async route=>{
    const path=new URL(route.request().url()).pathname.split('/admin/')[1];
    let data:unknown=[];
    if(path==='permissions')data=['content.read','content.write','catalog.read','catalog.write','settings.read','settings.write'];
    if(path==='storefront/templates')data=[template];
    if(path==='storefront/manifest')data={sections:[{type:'hero',label:'معرفی',fields:[
      {key:'image',label:'عکس اصلی',type:'image'},{key:'price',label:'قیمت',type:'text'},{key:'logo',label:'نشان',type:'image'},{key:'name',label:'فروشنده',type:'text'},{key:'title',label:'عنوان بخش',type:'text'}]},{type:'product-main',label:'اطلاعات و خرید محصول',fields:[]}],manifests:[]};
    if(path==='storefront/templates/details/preview')data={token:'fixture'};
    if(path==='products/p42')data={id:'p42',slug:'test',name:'محصول نمونه',state:'draft',category_ids:[],media:[],attributes:[],variants:[],description:'',short_description:'',seo:{title:'',description:'',canonical_url:'',robots:'index,follow',og_image_url:''}};
    await route.fulfill({json:{data}});
  });
  const inspector=ts.transpileModule(readFileSync("../packages/next-storefront/preview.tsx","utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  }).outputText;
  await page.route(origin+'/preview/**',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:
    `<section data-section-id="one"><button data-commerce-field="image">تصویر محصول</button></section><section data-section-id="main"><button data-commerce-field="image">عکس کالا</button></section>
     <script>const exports={}; const require=()=>({useEffect:mount=>mount()});
       ${inspector}
       exports.CommercePreviewInspector({adminOrigin:${JSON.stringify(new URL(baseURL!).origin)},resourceId:"p42"});
     </script>`}));
  await page.goto('/admin/theme-content');
  await expect(page.locator('#one-image a')).toHaveAttribute('href','/admin/products');
  await expect(page.locator('#one-name a')).toHaveAttribute('href','/admin/store');
  await page.locator('.sf-builder-toolbar').getByRole('button',{name:'پیش‌نمایش',exact:true}).click();
  const frame=page.frameLocator('.sf-builder-canvas iframe');
  await frame.getByText('عکس کالا').click();
  await expect(page.locator('#main-image')).toBeFocused();
  await expect(page.locator('#main-image a')).toHaveAttribute('href','/admin/products?entry=p42&area=media');
  const views=page.getByRole('group',{name:'نمای ویرایشگر'});
  if(await views.isVisible())await views.getByText('پیش‌نمایش').click();
  await frame.getByText('تصویر محصول').click();
  const link=page.getByRole('link',{name:'ویرایش عکس‌های همین محصول'});
  await expect(link).toHaveAttribute('href','/admin/products?entry=p42&area=media');
  await expect(link.locator('..')).toBeFocused();
  await expect(page.locator('#one-price')).toContainText('قیمت محصول به تومان');
  await expect(page.locator('#one-price a')).toHaveAttribute('href','/admin/products?entry=p42');
  await expect(page.locator('#one-logo')).toContainText('نشان فروشگاه');
  await expect(page.locator('#one-logo a')).toHaveAttribute('href','/admin/store?area=images');
  await link.locator('..').screenshot({scale:'css',path:'/tmp/binding-'+info.project.name+'.png'});
  const title=page.getByLabel('عنوان بخش',{exact:true});
  await title.fill('پیش‌نویس');
  page.once('dialog',d=>d.dismiss());
  await link.click();
  await expect(title).toHaveValue('پیش‌نویس');
  page.once('dialog',d=>d.accept());
  await link.click();
  await expect(page.locator('#admin-product-info input[name=name]')).toHaveValue('محصول نمونه');
  await expect(page.locator('#admin-product-media')).toBeInViewport();
});

test('کلیک روی بنر واکنش‌گرا فیلد تصویر نمایش‌داده‌شده را انتخاب می‌کند',async({page},info)=>{
  const inspector=ts.transpileModule(readFileSync("../packages/next-storefront/preview.tsx","utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  }).outputText;
  await page.route('https://preview.example.test/**',route=>{
    if(route.request().resourceType()==='image')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="teal"/></svg>'});
    return route.fulfill({contentType:'text/html; charset=utf-8',body:`<meta name="viewport" content="width=device-width, initial-scale=1">
      <section data-section-id="banner" data-commerce-field="background" style="padding:32px">
        <picture><source media="(max-width:640px)" data-commerce-field="phone" srcset="/phone.svg">
          <img data-commerce-field="wide" src="/wide.svg" alt="بنر"></picture>
      </section>
      <output></output>
      <script>const exports={}; const require=()=>({useEffect:mount=>mount()});
        ${inspector}
        window.addEventListener("message",e=>{if(e.data.type==="commerce:select-section")document.querySelector("output").textContent=e.data.field});
        exports.CommercePreviewInspector({adminOrigin:location.origin});
      </script>`});
  });
  await page.goto('https://preview.example.test/');
  const img=page.getByRole('img',{name:'بنر'});
  const expected=info.project.name==='mobile'?'phone':'wide';
  await expect.poll(()=>img.evaluate(el=>(el as HTMLImageElement).currentSrc)).toContain('/'+expected+'.svg');
  await img.click();
  await expect(page.locator("output")).toHaveText(expected);
  await page.locator("section").click({position:{x:10,y:10}});
  await expect(page.locator("output")).toHaveText("background");
});

test('عرض واقعی پیش‌نمایش و تغییر مستقل پس‌زمینه موبایل',async({page,baseURL},info)=>{
  const origin=process.env.ADMIN_STOREFRONT_URL;
  test.skip(!origin,'Requires preview origin');
  const template={id:'summer',kind:'home',name:'خانه',revision:1,document:{version:1,theme:'studio',seo:{title:'',description:''},
    sections:[{id:'cover',type:'cover',settings:{image1:'/media/desktop.svg',image2:'/media/mobile.svg'}}]}};
  let saved:Record<string,string>|undefined;
  await page.context().addCookies([{name:'commerce_access',value:'fixture',url:baseURL!}]);
  await page.route('**/api/v1/admin/**',async route=>{
    const path=new URL(route.request().url()).pathname.split('/admin/')[1];
    let data:unknown=[];
    if(path==='permissions')data=['content.read','content.write'];
    if(path==='storefront/templates')data=[template];
    if(path==='storefront/manifest')data={sections:[{type:'cover',label:'بنر اصلی',fields:[
      {key:'image1',label:'پس‌زمینه پیش‌فرض',type:'image'},{key:'image2',label:'پس‌زمینه موبایل',type:'image'}]}],manifests:[]};
    if(path==='storefront/templates/summer/preview')data={token:'fixture'};
    if(path==='content/media')data={url:'/media/new-phone.svg'};
    if(path==='storefront/templates/summer/content'){
      const document=route.request().postDataJSON().document;
      saved=document.sections[0].settings;
      data={...template,document,revision:2};
    }
    await route.fulfill({json:{data}});
  });
  const inspector=ts.transpileModule(readFileSync("../packages/next-storefront/preview.tsx","utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  }).outputText;
  await page.route('**/media/*.svg',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60"><rect width="100" height="60" fill="teal"/></svg>'}));
  await page.route(origin+'/preview/**',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`
    <style>body{margin:0}.cover{--commerce-cover-field:image1;background:#00695c;color:white;padding:48px}
    @media(max-width:640px){.cover{--commerce-cover-field:image2;background:#214675}}</style>
    <main data-section-id="cover"><section class="cover" data-commerce-background="--commerce-cover-field">بنر اصلی</section></main>
    <script>const exports={}; const require=()=>({useEffect:mount=>mount()});
      ${inspector}
      exports.CommercePreviewInspector({adminOrigin:${JSON.stringify(new URL(baseURL!).origin)}});
    </script>`}));
  await page.goto('/admin/theme-content');
  await page.locator('.sf-builder-toolbar').getByRole('button',{name:'پیش‌نمایش',exact:true}).click();
  const banner=page.frameLocator('.sf-builder-canvas iframe').locator('.cover');
  const tabs=page.getByRole('group',{name:'نمای ویرایشگر'});
  const width=()=>banner.evaluate(el=>el.ownerDocument.defaultView!.innerWidth);
  await expect.poll(width).toBe(1280);
  await page.getByRole('button',{name:'نمایش در اندازه واقعی'}).click();
  await expect.poll(width).toBe(1280);
  await page.getByRole('button',{name:'جا دادن پیش‌نمایش در قاب'}).click();
  await banner.click();
  await expect(page.locator('#cover-image1')).toBeFocused();
  if(await tabs.isVisible())await tabs.getByText('پیش‌نمایش').click();
  await page.getByRole('button',{name:'پیش‌نمایش موبایل',exact:true}).click();
  await expect.poll(width).toBe(390);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  await page.locator('.sf-builder-preview').screenshot({scale:'css',path:'/tmp/css-panel-'+info.project.name+'.png'});
  await banner.click();
  const image=page.locator('#cover-image2');
  await expect(image).toBeFocused();
  await image.setInputFiles({name:'phone.png',mimeType:'image/png',buffer:Buffer.from('fixture')});
  await expect(page.locator('.sf-content-image-preview img[src$="new-phone.svg"]')).toHaveCount(1);
  await page.getByRole('button',{name:'ذخیره پیش‌نویس',exact:true}).click();
  await expect.poll(()=>saved).toEqual({image1:'/media/desktop.svg',image2:'/media/new-phone.svg'});
});

test('repeatable FAQ can be reordered, copied, edited and saved independently',async({page,baseURL},info)=>{
 await page.context().addCookies([{name:'commerce_access',value:'fixture',url:baseURL!}]);
 const blocks=[{id:'one',title:'ارسال',text:'پاسخ اول'},{id:'two',title:'مرجوعی',text:'پاسخ دوم'}];
 const template={id:'questions',kind:'page',key:'help',name:'راهنما',revision:1,published_release_id:null,
   document:{version:1,theme:'reference',seo:{title:'',description:''},sections:[{id:'faq',type:'faq',settings:{title:'سؤال‌ها'},blocks}]}};
 await page.route('**/api/v1/admin/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  let data:unknown=[];
  if(path.endsWith('/permissions'))data=['content.read','content.write'];
  if(path.endsWith('/manifest'))data={sections:[{type:'faq',label:'پرسش‌ها',blocks:true,fields:[{key:'title',type:'text',label:'عنوان بخش'}]}]};
  if(path.endsWith('/templates'))data=[template];
  if(path.endsWith('/questions/preview'))data={token:'fixture'};
  if(path.endsWith('/questions/content')){
    template.document=route.request().postDataJSON().document;
    template.revision++;
    data=template;
  }
  await route.fulfill({json:{data}});
 });
 const origin=process.env.ADMIN_STOREFRONT_URL;
 if(origin){
   const inspector=ts.transpileModule(readFileSync("../packages/next-storefront/preview.tsx","utf8"),{
     compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
   }).outputText;
   await page.route(origin+'/preview/**',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:
    `<section data-section-id="faq"><h2 data-commerce-field="title">سؤال‌ها</h2>
       ${blocks.map(b=>`<details data-commerce-block="${b.id}"><summary data-commerce-block-field="title">${b.title}</summary><p data-commerce-block-field="text">${b.text}</p></details>`).join('')}
     </section>
     <script>
       const exports={};
       const require=()=>({useEffect:mount=>mount()});
       ${inspector}
       exports.CommercePreviewInspector({adminOrigin:${JSON.stringify(new URL(baseURL!).origin)}});
     </script>`}));
 }
 await page.goto('/admin/theme-content');
 await page.locator('.sf-builder-blocks').waitFor({state:'attached'});
 const settings=page.locator('.sf-builder-pane-tabs').getByRole('button',{name:'تنظیمات'});
 if(await settings.isVisible())await settings.click();
 const rows=page.locator('.sf-builder-blocks > [role=group]');
 await expect(rows).toHaveCount(2);
 if(origin){
   await page.locator('.sf-builder-toolbar').getByRole('button',{name:'پیش‌نمایش',exact:true}).click();
   const iframe=page.frameLocator('.sf-builder-canvas iframe');
   await iframe.getByText('مرجوعی').click();
   await expect(rows.nth(1).locator('input')).toBeFocused();
   const preview=page.locator('.sf-builder-pane-tabs').getByText('پیش‌نمایش',{exact:true});
   if(await preview.isVisible())await preview.click();
   await iframe.getByText('پاسخ دوم').click();
   await expect(rows.nth(1).locator('textarea')).toBeFocused();
   await rows.nth(1).locator('textarea').fill('پاسخ ویرایش‌شده');
 }
 const action=(n:number,name:string)=>rows.nth(n).getByRole('button',{name,exact:true});
 await expect(action(0,'بالاتر')).toBeDisabled();
 await action(1,'بالاتر').click();
 await action(0,'تکثیر').click();
 await expect(rows).toHaveCount(3);
 await rows.nth(1).locator('input').fill('مرجوعی کالای معیوب');
 await expect(rows.first().locator('input')).toHaveValue('مرجوعی');
 page.once('dialog',d=>d.dismiss());
 await action(1,'حذف مورد').click();
 await expect(rows).toHaveCount(3);
 const actions=rows.nth(1).locator('.sf-item-actions');
 await actions.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await expect.poll(()=>actions.locator('button').evaluateAll(buttons=>buttons.every(button=>{
   const rect=button.getBoundingClientRect();
   return button.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
 }))).toBe(true);
 await page.screenshot({path:'/tmp/repeated-viewport-'+info.project.name+'.png'});
 await page.getByRole('button',{name:'ذخیره پیش‌نویس',exact:true}).click();
 await expect.poll(()=>template.revision).toBe(2);
 const saved=template.document.sections[0].blocks;
 expect(saved.map(b=>b.title)).toEqual(['مرجوعی','مرجوعی کالای معیوب','ارسال']);
 expect(new Set(saved.map(b=>b.id)).size).toBe(3);
 expect(saved[0].id).toBe('two');
 if(origin)expect(saved.map(b=>b.text)).toEqual(['پاسخ ویرایش‌شده','پاسخ ویرایش‌شده','پاسخ اول']);
 expect(saved[2].id).toBe('one');
});

test("theme preparation continues polling after the first status refresh fails",async({page,baseURL})=>{
 let prepared=false,failed=false,reads=0;
 await page.context().addCookies([{name:"commerce_access",value:"fixture",url:baseURL!}]);
 await page.route("**/api/v1/admin/**",async route=>{
   const path=new URL(route.request().url()).pathname.replace("/api/v1/admin","");
   let data:unknown=[];
   if(path==="/permissions")data=["content.read","content.write","settings.write"];
   if(path==="/storefront/manifest")data={sections:[]};
   if(path==="/storefront/imports/status")data={online:true};
   if(path==="/storefront/imports"){
     if(prepared&&!failed){failed=true;return route.fulfill({status:503,json:{error:{message:"temporary"}}});}
     if(prepared)reads++;
     data=[{id:"recover",package:{label:"قالب آزمایشی",version:"2.0.0"},state:prepared?"ready":"uploaded",operation:"",updated_at:prepared?"2":"1",scope:[],preview_url:"http://localhost:3096"}];
   }
   if(path==="/storefront/imports/recover/prepare"){prepared=true;data=true;}
   await route.fulfill({json:{data}});
 });
 await page.goto("/admin/theme-content");
 await page.getByText("قالب‌های فروشگاه و نصب بسته جدید",{exact:true}).click();
 await page.getByRole("button",{name:"آماده‌سازی",exact:true}).click();
 await expect(page.getByText("قالب آماده بررسی شماست",{exact:true})).toBeVisible({timeout:15000});
 expect(failed).toBe(true);
 expect(reads).toBeGreaterThan(0);
 await expect(page.getByRole("link",{name:"مشاهده پیش‌نمایش",exact:true})).toBeVisible();
});
