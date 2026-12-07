import {test,expect} from '@playwright/test';
const guide=process.env.DESIGNER_GUIDE_URL;
test.skip(!guide,'requires the independently extracted designer guide');

test('designer guide supports API setup, copy actions and mobile navigation',async({page},info)=>{
 await page.goto(guide!);
 await expect(page.getByRole('heading',{level:1})).toContainText('شما طراحی کنید');
 const api=page.getByLabel('نشانی API فروشگاه آزمایشی');
 await api.fill('https://sandbox.example.com/api/v1');
 await page.getByRole('button',{name:'آماده‌کردن دستور',exact:true}).click();
 await expect(page.locator('#setup-command')).toHaveText('npm run commerce:setup -- --api https://sandbox.example.com/api/v1');
 await page.getByRole('button',{name:'کپی دستور راه‌اندازی',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('دستور کپی شد');
 await api.fill('https://sandbox.example.com/invalid');
 await page.getByRole('button',{name:'آماده‌کردن دستور',exact:true}).click();
 await expect(page.locator('#api-help')).toContainText('نشانی معتبر');
 await expect(page.locator('#setup-command')).toContainText('https://sandbox.example.com/api/v1');
 await page.getByRole('navigation',{name:'بخش‌های راهنما'}).getByRole('link',{name:'۴ تحویل نهایی'}).click();
 await expect(page).toHaveURL(/#deliver$/);
 await expect(page.getByRole('heading',{name:'قالب را با یک دستور تحویل بدهید'})).toBeVisible();
 await page.getByRole('navigation',{name:'بخش‌های راهنما'}).getByRole('link',{name:'؟ راهنما و رفع خطا'}).click();
 await page.getByText('محصولی نمایش داده نمی‌شود یا fetch failed می‌بینم',{exact:true}).click();
 await expect(page.getByText(/API آزمایشی باید روشن و دارای محصول فعال باشد/)).toBeVisible();
 await page.goto(guide!);
 await page.evaluate(()=>document.fonts.ready);
 await page.screenshot({path:`/tmp/commerce-designer-guide-${info.project.name}.png`,fullPage:true});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
});
