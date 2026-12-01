# اتصال قالب مستقل در سه مرحله

قالب یک پروژه Next.js مستقل است. طراحی و مسیرهای آن در مخزن خودش می‌مانند. هسته فقط API، اطلاعات فروشگاه، سفارش و فیلدهای محتوایی معرفی‌شده را تأمین می‌کند.

## ۱. پروژه مستقل را بگیر

Node.js 24 و npm لازم‌اند. نیازی به نصب سورس بک‌اند یا دسترسی دیتابیس در محیط طراحی نیست:

```bash
curl -fsSL https://raw.githubusercontent.com/amanc1361/commerce-platform/v1.1.0/create-storefront -o create-storefront
bash create-storefront my-shop
cd my-shop
npm ci
npm run dev
```

فایل `.env.local` برای نصب محلی `http://localhost:8088/api/v1` آماده است. برنامه قالب در `http://localhost:3000` اجرا می‌شود. در محیط دیگر، فقط `INTERNAL_API_URL`، `PUBLIC_URL` و `ADMIN_ORIGIN` را مطابق نصب مقصد تنظیم کن. توکن مدیر برای دریافت محصولات و طراحی لازم نیست.

طراحی در `theme/`، `components/` و صفحات `app/` انجام می‌شود. فونت، CSS و تصاویر همراه همین پروژه‌اند. SDKهای نسخه‌دار در `vendor/` هستند؛ مخزن را می‌توان به محیط دیگری منتقل کرد.

اگر قالب آماده داری، tarballهای داخل `vendor/` و تنظیمات Next starter را به پروژه خودت منتقل کن. داده کارت‌های محصول را به `commerce.getProducts()`، صفحه محصول را به `commerce.getProduct(slug)` و دکمه‌های خرید را به SDK مرورگر متصل کن. ظاهر آماده به‌طور خودکار از روی یک ZIP به مدل داده تبدیل نمی‌شود؛ این نگاشت یک‌بار در سورس قالب انجام می‌شود.

```tsx
// Server Component: محصول و محتوای اصلی برای SSR/SEO
import {createCommerceStorefront} from '@commerce/next-storefront/server';
const commerce = createCommerceStorefront();
const products = await commerce.getProducts();
```

```tsx
// Client Component: در رویداد دکمه خرید
import {createBrowserStorefront} from '@commerce/next-storefront/browser';
const commerce = createBrowserStorefront();
await commerce.cart.addCartItem({product_id: product.id, variant_id, quantity: 1});
```

Header، Footer و کارت‌ها را با ظاهر خودت نگه دار. اطلاعات ثابت محصول را حذف و داده واقعی را به همان props وصل کن. ورود، سبد و سفارش از SDK آماده استفاده می‌کنند. تنظیمات قابل ویرایش را در manifest معرفی کن؛ پنل قالب یا صفحه را به‌جای طراح طراحی نمی‌کند.

## ۲. بسته قالب را بساز

این مرحله برای توسعه‌دهنده و انتشار نسخه است. یک مخزن ایمیج قابل دسترس فروشگاه انتخاب کن، با Docker به رجیستری وارد شو و تصویر معرفی WebP قالب را در `theme/preview.webp` بگذار. نسخه tag باید با `theme/manifest.json` برابر باشد:

```bash
npm run commerce:pack -- --build --image ghcr.io/YOUR_ACCOUNT/my-shop:1.0.0
```

نسخه `1.0.0` مثال است؛ اگر نسخه manifest فعلی `1.1.0` است، همان مقدار را بده. خروجی `theme-package.zip` است. این فایل فقط هویت قالب، digest ایمیج منتشرشده، شناسنامه و تصویر معرفی را دارد؛ رمز، `.env` یا سورس اجرایی داخل ZIP قرار نمی‌گیرد.

مسئول استقرار یک‌بار مخزن ایمیج همین قالب را در worker فروشگاه مورد اعتماد قرار می‌دهد. برای رجیستری خصوصی، دسترسی خواندن روی میزبان فروشگاه نیز لازم است. این تنظیم مربوط به تحویل و استقرار است و برای طراحی صفحات لازم نیست.

## ۳. از پنل وارد کن

در پنل، بخش قالب‌های فروشگاه را باز کن:

۱. فایل `theme-package.zip` را انتخاب کن.
۲. «آماده‌سازی» را بزن و پیش‌نمایش را باز کن.
۳. صفحات موردنظر را انتخاب و «فعال‌سازی» را تأیید کن.

فقط سرویس فروشگاه عوض می‌شود. دیتابیس، ادمین، کاربران و سفارش‌ها حفظ می‌شوند. در صورت ناسازگاری، پیام واقعی نمایش داده می‌شود. بازگشت از همان بخش انجام می‌شود و تغییرات بعدی محتوا بی‌صدا بازنویسی نمی‌شوند.

برای worker و استقرار اولیه هسته، راهنمای فنی [theme-package.md](theme-package.md) است. بعد از آماده‌شدن هسته، طراح برای هر قالب جدید فقط مراحل همین صفحه را تکرار می‌کند.
