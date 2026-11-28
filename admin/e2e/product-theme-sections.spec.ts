import {test,expect} from '@playwright/test';
const storefront=process.env.PILOT_STOREFRONT_URL;
test.skip(!storefront||!process.env.PILOT_ADMIN_PASSWORD,'requires studio 1.1 theme on an isolated pilot');
test('video, comparison and complements render server-side and related changes invalidate cache',async({page,baseURL},info)=>{
 test.setTimeout(120000);
 await page.goto('/admin-login');await page.getByLabel('نام کاربری',{exact:true}).fill('pilot-admin');await page.getByLabel('رمز عبور',{exact:true}).fill(process.env.PILOT_ADMIN_PASSWORD!);await page.getByRole('button',{name:'ورود به پنل',exact:true}).click();await expect(page).toHaveURL(/\/admin$/);
 const api=`${baseURL}/api/v1`;
 const products=(await(await page.request.get(`${api}/products?view=card&limit=2`)).json()).data;const [product,other]=products;expect(other.id).toBeTruthy();
 const templates=(await(await page.request.get(`${api}/admin/storefront/templates`)).json()).data;const template=templates.find((t:{kind:string;key:string})=>t.kind==='product'&&t.key==='default');expect(template.document.theme_version).toBe('1.1.0');
 const original=structuredClone(template.document);const relations=(await(await page.request.get(`${api}/admin/products/${product.id}/related`)).json()).data;
 async function save(document:unknown){const current=(await(await page.request.get(`${api}/admin/storefront/templates/${template.id}`)).json()).data;const saved=await page.request.put(`${api}/admin/storefront/templates/${template.id}`,{data:{revision:current.revision,document}});expect(saved.status(),await saved.text()).toBe(200);const detail=(await saved.json()).data;const published=await page.request.post(`${api}/admin/storefront/templates/${template.id}/publish`,{data:{revision:detail.revision}});expect(published.status(),await published.text()).toBe(200)}
 async function related(items:unknown[]){const response=await page.request.put(`${api}/admin/products/${product.id}/related`,{data:{items}});expect(response.status(),await response.text()).toBe(200)}
 const noJS=await page.context().browser()!.newContext({javaScriptEnabled:false,viewport:page.viewportSize()||undefined});const customer=await noJS.newPage();
 try{
  await related([{product_id:other.id,relation_type:'accessory',position:0}]);const document=structuredClone(original);document.sections.push({id:'test-video',type:'product-video',settings:{title:'ویدئوی معرفی نمونه',src:'/pilot/sample-video.mp4',poster:'/pilot/apparel-1.svg'}},{id:'test-comparison',type:'product-comparison',settings:{title:'مقایسه مشخصات واقعی',slug:other.slug}},{id:'test-complements',type:'product-complements',settings:{title:'مکمل‌های این محصول',relation:'مکمل‌ها',limit:'4'}});await save(document);
  await customer.goto(`${storefront}/product/${product.slug}`);await expect(customer.getByRole('heading',{name:'مقایسه مشخصات واقعی',exact:true})).toBeVisible();await expect(customer.locator('.studio-comparison')).toContainText(other.name);await expect(customer.locator('.studio-comparison')).toContainText('ریال');await expect(customer.locator('.studio-video video')).toHaveAttribute('controls','');await expect(customer.locator('.studio-video video')).toHaveAttribute('preload','none');await expect(customer.getByRole('heading',{name:'مکمل‌های این محصول',exact:true})).toBeVisible();expect(await customer.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  await customer.locator('.studio-comparison').screenshot({path:`/tmp/commerce-comparison-${info.project.name}.png`});
  await related([]);await customer.reload();await expect(customer.getByRole('heading',{name:'مکمل‌های این محصول',exact:true})).toHaveCount(0);
 }finally{await save(original);await related(relations);await noJS.close()}
});
