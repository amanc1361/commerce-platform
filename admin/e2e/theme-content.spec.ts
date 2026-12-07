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
 let activated=false;
 await page.route('**/api/v1/admin/**',async route=>{
  const path=new URL(route.request().url()).pathname.replace('/api/v1/admin','');
  let data:unknown=[];
  if(path==='/permissions')data=['content.read','content.write','settings.write'];
  if(path==='/storefront/manifest')data={sections:[]};
  if(path==='/storefront/imports/status')data={online:true};
  if(path==='/storefront/imports')data=[{id:'import-1',package:{label:'قالب بیرونی',version:'2.0.0',image:'registry.example.com/shop:2.0.0',digest:'sha256:test',platform:'linux/amd64'},state:activated?'active':'ready',operation:'',message:'',preview_url:'http://localhost:3096',scope:[]}];
  if(path==='/storefront/imports/import-1/plan')data=[
   {scope:'home',name:'صفحه اصلی',compatible:false,new:false,message:'محتوای عنوان مقصد ندارد؛ نگاشت قالب را تکمیل کنید.'},
   {scope:'page:about',name:'درباره ما',compatible:true,new:true,message:'صفحه جدید همراه قالب ایجاد می‌شود.'},
  ];
  if(path==='/storefront/imports/import-1/activate'){
   expect(route.request().postDataJSON()).toEqual({scope:['page:about']});activated=true;data=true;
  }
  await route.fulfill({json:{data}});
 });
 await page.goto('/admin/theme-content');
 await page.getByText('قالب‌های فروشگاه و نصب بسته جدید',{exact:true}).click();
 await page.getByRole('button',{name:'بررسی سازگاری و انتقال محتوا',exact:true}).click();
 await expect(page.getByLabel('گزارش انتقال محتوا')).toContainText('نیازمند اصلاح نگاشت');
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
