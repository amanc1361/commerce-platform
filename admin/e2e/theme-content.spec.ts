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
 await page.screenshot({path:`/tmp/commerce-theme-content-${info.project.name}.png`,fullPage:true});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
});
