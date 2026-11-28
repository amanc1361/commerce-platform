import {test,expect} from "@playwright/test";
const first=process.env.PILOT_STOREFRONT_URL,second=process.env.PILOT_SECOND_STOREFRONT_URL;
test.skip(!first||!second||!process.env.PILOT_ADMIN_PASSWORD,"requires two disposable stores");
test("one production build serves two independent stores and SEO origins",async({request,browser,page},info)=>{
 test.setTimeout(60000);
 const a=(await(await request.get(`${first}/api/v1/store-profile`)).json()).data;
 const b=(await(await request.get(`${second}/api/v1/store-profile`)).json()).data;
 expect(a.name).toBe('پوشاک پایلوت');expect(b.name).toBe('خانه پایلوت');
 const firstHTML=await(await request.get(first!)).text(),secondHTML=await(await request.get(second!)).text();
 expect(firstHTML).toContain('sf-theme-classic');expect(secondHTML).toContain('sf-theme-reference');
 expect(firstHTML).toContain('پیراهن نخی');expect(secondHTML).toContain('چراغ رومیزی');
 expect(firstHTML).not.toContain('چراغ رومیزی');expect(secondHTML).not.toContain('پیراهن نخی');
 for(const [own,other]of [[first!,second!],[second!,first!]]){
  const robots=await request.get(`${own}/robots.txt`);expect(robots.status()).toBe(200);
  const robotsText=await robots.text();expect(robotsText).toContain(`${own}/sitemap.xml`);expect(robotsText).not.toContain(`${other}/sitemap.xml`);
  const sitemap=await request.get(`${own}/sitemap.xml`);expect(sitemap.status()).toBe(200);
  expect(await sitemap.text()).toContain(`${own}/product/`);expect(await sitemap.text()).not.toContain(`${other}/product/`);
 }
 expect((await request.get(`${second}/product/apparel-product-1`)).status()).toBe(404);
 expect((await request.get(`${first}/product/home-product-1`)).status()).toBe(404);
 const login=await request.post(`${first}/api/v1/auth/password`,{data:{username:'pilot-admin',password:process.env.PILOT_ADMIN_PASSWORD}});expect(login.status()).toBe(200);
 const access=(await login.json()).access_token;
 expect((await request.get(`${second}/api/v1/admin/permissions`,{headers:{Authorization:`Bearer ${access}`}})).status()).toBe(401);
 const noJS=await browser.newContext({javaScriptEnabled:false,viewport:page.viewportSize()||undefined});
 const customer=await noJS.newPage();
 await customer.goto(`${first}/product/apparel-product-1`);
 await expect(customer.getByRole('heading',{name:'پیراهن نخی آستین بلند',exact:true})).toBeVisible();
 await expect(customer.getByText('پنبه',{exact:true})).toBeVisible();
 await customer.screenshot({path:`/tmp/commerce-apparel-product-${info.project.name}.png`,fullPage:true});
 await customer.goto(second!);
 await expect(customer.getByRole('heading',{name:'خانه پایلوت',exact:true})).toBeVisible();
 await customer.screenshot({path:`/tmp/commerce-home-${info.project.name}.png`,fullPage:true});
 await noJS.close();
});
