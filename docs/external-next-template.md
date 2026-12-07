# طراحی قالب در پروژه مستقل Next.js

قالب یک برنامه Next.js مستقل است. بک‌اند داده و تنظیمات قابل ویرایش را نگه می‌دارد؛ کامپوننت‌ها و CSS در مخزن قالب می‌مانند. شناسنامه JSON مشخص می‌کند هر بخش چه فیلدهایی دارد. ادمین همان فیلدها را بدون تغییر فرم‌های هسته نمایش می‌دهد.


## SDK یکپارچه 0.2.0

این قابلیت با هسته v1.1.1 منتشر شده و نصب محلی به آن ارتقا یافته است. برای هر نصب دیگر باید backend و admin جدید و worker آماده باشند؛ ایمیج‌های قبلی دارای ایمپورت نیستند. مجموعه تست جداگانه برای این انتشار اجرا نشده است. [بسته‌بندی، نصب worker و ایمپورت](theme-package.md).

منطق ارتباطی آماده در SDK است؛ قالب JSX و CSS اختصاصی خودش را حفظ می‌کند:

```tsx
import {createBrowserStorefront} from '@commerce/next-storefront/browser';
const commerce = createBrowserStorefront();
// در رویدادهای Client Component:
// await commerce.auth.requestOTP(phone)
// await commerce.auth.verifyOTP(phone, code)
// await commerce.cart.addCartItem({product_id, variant_id, quantity: 1})
// await commerce.storefront.createOrder(orderInput, idempotencyKey)
```

SDK نشست مشتری را از مدیر جدا نگه می‌دارد. نام کاربری/رمز staff برای ورود مدیریت است؛ ورود عمومی مشتری از مسیر OTP موجود استفاده می‌کند. API مرورگر هم‌مبدأ است و فایل proxy starter باید حفظ شود. فایل‌های قبلی `lib/api`، `shopping-cart` و `storefront-client` اکنون adapter SDK هستند.

## صفحه اختصاصی با محتوای قابل ویرایش

نیازی نیست برای متن و تصویر یک صفحه اختصاصی، JSX آن را با renderer عمومی عوض کنید. فیلدهای محتوایی را به یک section در manifest و سند صفحه وصل کنید؛ پنل موجود همان فیلدها را ویرایش می‌کند. این helper مخزن محتوای جدا یا صفحه خودکار نمی‌سازد.

```tsx
import {defineContent, readContent} from '@commerce/next-storefront/content';
import {createCommerceStorefront} from '@commerce/next-storefront/server';
const commerce = createCommerceStorefront();
const fields = defineContent({
  title: {label: 'عنوان', type: 'text'},
  introduction: {label: 'معرفی', type: 'textarea'},
});
export default async function AboutPage() {
  const content = await commerce.getContent('page', 'about');
  const values = readContent(content.section('about-copy'), fields);
  return <main className="existing-about-layout">
    <h1>{values.title}</h1><p>{values.introduction}</p>
  </main>;
}
```

برای این مثال، قالب منتشرشده `kind=page,key=about` با section دارای `id=about-copy` و فیلدهای `title,introduction` لازم است. `contentDefinition` همان تعریف فیلد را به definition سازگار شناسنامه تبدیل می‌کند؛ خروجی باید در manifest ثبت‌شده قرار گیرد. اگر از مقادیر پویا مانند `{{store.name}}` استفاده می‌کنید، context واقعی را آرگومان سوم `readContent` بدهید. بلوک و visibility باید مطابق تصمیم طراح مصرف شوند؛ برای مخفی‌کردن کل بخش، نبود خروجی `content.section(...)` را نیز در JSX لحاظ کنید.

توابع `productMetadata`، `productJSONLD` و `serializeJSONLD` از مسیر `@commerce/next-storefront/seo` در دسترس‌اند. تنظیم `metadataBase`، سیاست noindex قالب و canonicalهای اختصاصی همچنان وظیفه صفحه Next.js است؛ helper اطلاعات تجاری ساختگی اضافه نمی‌کند.

دستورهای `commerce:check` و `commerce:pack` در starter جدید اضافه شده‌اند. `theme/capabilities.json` و endpoint شناسنامه باید صفحه‌ها، registry و نسخه واقعی قالب‌های نصب‌شده را اعلام کنند. نسخه شناسنامه قالب از نسخه SDK مستقل است.

## ساخت پروژه آماده اتصال

از مخزن commerce-platform اجرا کنید. مقصد باید پوشه جدید باشد.

```bash
./new-next-storefront /path/to/client-storefront
cd /path/to/client-storefront
npm install
cp .env.example .env.local
npm run dev
```

پروژه ساخته‌شده مخزن Git مستقل و نسخه بسته‌بندی‌شده SDK داخل `vendor/` دارد. به مسیر فایل‌ها یا node_modules مخزن هسته وابسته نیست. بعد از نصب اول، lockfile را در مخزن مشتری ثبت کنید و در CI از `npm ci` استفاده کنید.

در `.env.local`، `INTERNAL_API_URL` را نشانی API هسته، `PUBLIC_URL` را نشانی فروشگاه و `ADMIN_ORIGIN` را مبدأ پنل قرار دهید. اطلاعات اتصال دیتابیس و کلیدهای پرداخت متعلق به بک‌اند هستند.

## اگر پروژه Next.js آماده دارید

فایل‌های tarball سه بسته `@commerce/storefront-contract`، `@commerce/next-storefront` و `@commerce/theme-reference` را از vendor نمونه به پروژه خود منتقل و با npm نصب کنید. نام بسته‌ها را در `transpilePackages` تنظیمات Next.js اضافه کنید. نمونه تولیدشده تمام مسیرهای خانه، محصول، دسته، صفحه اختصاصی، حساب و خرید را نشان می‌دهد و مرجع اتصال است.

کامپوننت صفحه محصول را Server Component نگه دارید و اطلاعات را با `createCommerceStorefront` از `@commerce/next-storefront/server` دریافت کنید. قسمت‌های تعاملی مثل انتخاب تنوع و سبد می‌توانند Client Component باشند. برای بخش‌های قابل مدیریت، به `CommerceSections` از مسیر `/render`، اطلاعات صفحه و map کامپوننت‌های خودتان را بدهید.

```tsx
import {createCommerceStorefront} from '@commerce/next-storefront/server';
import {CommerceSections} from '@commerce/next-storefront/render';
import {studio} from '@/theme';
const commerce=createCommerceStorefront();
export default async function Home(){
  const [template,store]=await Promise.all([
    commerce.getTemplate('home'),commerce.getStore()
  ]);
  return <CommerceSections commerce={commerce} template={template}
    themes={{studio}} context={{store}}/>;
}
```

از صفحات تولیدشده، الگوی `generateMetadata`، canonical، اطلاعات ساختاریافته، robots و sitemap را نیز نگه دارید. دریافت داده‌های محتوایی صفحه را به useEffect منتقل نکنید. SDK فقط پاسخ‌های عمومی را کش می‌کند؛ پیش‌نمایش و اطلاعات حساب کش مشترک ندارند.

## بخش اختصاصی و اتصال پنل

نمونه `theme/manifest.json` و `theme/index.tsx` راهنمای سایز اختصاصی دارند. فایل `theme/product-sections.tsx` نیز ویدئو، مقایسه قیمت و مشخصات دو محصول و کالاهای مکمل/پیشنهادی را با داده واقعی API رندر می‌کند. این بخش‌ها Server Component هستند و فیلدهایشان از شناسنامه در پنل ساخته می‌شود. ویدئو فایل MP4/WebM با نشانی HTTPS یا مسیر رسانه می‌گیرد؛ پخش خودکار ندارد و پیش از انتخاب کاربر فایل را دانلود نمی‌کند. روابط مکمل، مشابه، جایگزین و پیشنهاد بهتر در مدیریت محصول تنظیم می‌شوند. `inherits: commerce:v1` بخش‌های استاندارد را هم در دسترس قرار می‌دهد. برای یک بخش جدید، نام یکتا، عنوان و فیلدها را در شناسنامه و کامپوننت متناظر را در registry قالب تعریف کنید. انواع فیلد متن، متن بلند، تصویر، لینک، عدد، انتخاب و checkbox پشتیبانی می‌شوند. شماره نسخه شناسنامه ثبت‌شده ثابت است؛ برای تغییر ساختار نسخه جدید بدهید.

برنامه مستقل Next.js را اجرا و نشانی API را در `INTERNAL_API_URL` و نشانی خود برنامه را در `STOREFRONT_VERIFY_URL` تنظیم کنید. سپس بررسی محلی و اتصال را انجام دهید:

```bash
npm run commerce:check
npm run commerce:connect
```

دستور اول شناسنامه، ساختار صفحات محلی، فیلدها، منابع داده و وجود مسیرهای اعلام‌شده را بررسی می‌کند. دستور دوم فقط درخواست عمومی GET می‌فرستد و تطابق شناسنامه، نسخه، registry کامپوننت‌ها و مسیرهای سرویس در حال اجرا و دسترسی API فروشگاه را کنترل می‌کند. این مرحله رمز یا توکن مدیر نمی‌خواهد و محتوای فروشگاه را تغییر نمی‌دهد.

برای انتشار، از `commerce:pack` و واردکردن بسته در «محتوای قالب» استفاده کنید؛ آماده‌سازی، پیش‌نمایش، فعال‌سازی و بازگشت همگی از همان مسیر انجام می‌شوند. اسکریپت قدیمی ثبت و فعال‌سازی مستقیم از پروژه شروع حذف شده است. در پروژه‌های قبلی نیز اسکریپت `connect-theme.mjs` و دستورهای register/activate را حذف و ابزار بررسی اتصال جدید را جایگزین کنید.

`theme/pages.json` ساختار صفحات پیش‌فرض را تعیین می‌کند؛ صفحات اختصاصی در `theme/content-pages.json` و نگاشت ارتقا در `theme/page-mappings.json` تعریف می‌شوند. بسته جدید تعریف این صفحات را به پنل منتقل می‌کند و محتوای مدیر را با نگاشت امن حفظ می‌کند. برای قالب موجود، شناسه و قرارداد بخش‌های قابل ویرایش را سازگار نگه دارید؛ انتقال ساختار متفاوت به نگاشت مشخص محتوا نیاز دارد. کامپوننت و CSS جدید با ایمیج قالب منتشر می‌شوند و متن و تصویر بخش‌های موجود از پنل تغییر می‌کنند.

برای تحویل مشتری، برنامه Next.js را به‌صورت standalone/Docker منتشر کنید و نشانی storefront همان فروشگاه را به آن سرویس متصل کنید. API، ادمین، دیتابیس و رسانه‌های فروشگاه مستقل باقی می‌مانند. قالب به بک‌اند دسترسی مستقیم به دیتابیس نمی‌گیرد.

## تحویل به طراح بیرون از این محیط

بهترین شروع برای طراح، همین starter مستقل است. طراحی Header، Footer، کارت کالا و بخش‌ها در `theme/` انجام می‌شود. منطق SSR و مسیرهای محصول، دسته، سبد و خرید را از starter نگه دارد. برای هر بخش قابل تنظیم، شناسنامه و کامپوننت هم‌نام تحویل بدهد و موارد زیر را رعایت کند:

- `INTERNAL_API_URL` فقط سمت سرور و API مرورگر در همان دامنه از `/api/v1` عبور کند.
- عنوان، توضیح، canonical و Product JSON-LD با اطلاعات واقعی محصول از سرور ساخته شوند.
- قیمت، تنوع، ویژگی‌ها و موجودی از API خوانده شوند و داخل JSX ثابت نباشند.
- فونت‌ها، تصاویر و فایل‌های لازم داخل مخزن خودش باشند؛ به مسیرهای سیستم طراح وابسته نباشند.
- قبل از فعال‌سازی، بیلد production و نمایش بدون JavaScript، موبایل و مراحل خرید بررسی شوند.

اگر پروژه آماده از قبل دارید، نیازی به بازطراحی نیست؛ همین قراردادها را روی کامپوننت‌های آن وصل می‌کنیم. شناسنامه به‌تنهایی CSS و کامپوننت‌های پروژه را به هسته منتقل نمی‌کند.

برای ساخت Docker پس از ثبت lockfile:

```bash
docker build -t client-storefront:1.0.0 .
```

API و نشانی سایت هنگام اجرای کانتینر از محیط خوانده می‌شوند. Dockerfile قالب و tarballهای SDK همراه پروژه تحویل داده می‌شوند. در Actions هسته نیز بسته `next-storefront-starter` پس از بررسی نصب و بیلد مستقل آماده دانلود می‌شود.
