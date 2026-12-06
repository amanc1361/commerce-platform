# راهنمای جامع ساخت، راه‌اندازی و تحویل فروشگاه

## از هسته مشترک تا فروشگاه مستقل هر مشتری

این راهنما مسیر کامل استفاده از **Commerce Platform** را توضیح می‌دهد: دریافت کد، شناخت ساختار، اجرای نمونه محلی، ایجاد محصولات، ساخت قالب Next.js، اتصال پنل، انتشار نسخه، نصب روی سرور، راه‌اندازی دامنه و پرداخت، پشتیبان‌گیری و ارتقا. بنابراین می‌توان آن را هم به توسعه‌دهنده و طراح داد و هم برای اجرای مرحله‌به‌مرحله نصب از آن استفاده کرد.

مبنای فنی این سند، سورس پروژه در نسخه `v1.0.1`، قرارداد قالب نسخه `1` و مهاجرت‌های دیتابیس تا شماره `050` است. قالب نمونه studio شناسنامه `1.1.0` دارد؛ شماره نسخه قالب مستقل از شماره نسخه هسته است. دستورهای نصب سرور برای یک سرور اختصاصی فروشگاه با Linux AMD64 نوشته شده‌اند. نسخه مرجع سیستم‌عامل در مثال نصب Docker، Ubuntu 24.04 است.

**قاعده خواندن دستورها:** بالای هر بخش مشخص شده دستور در چه پوشه و روی چه ماشینی اجرا می‌شود. نام‌هایی مانند `acme`، `shop.example.com` و `admin.example.com` مثال‌اند و باید با مشخصات مشتری جایگزین شوند. دستورهای مربوط به ساخت مدیر، فعال‌سازی قالب، انتشار و بازیابی واقعاً وضعیت سامانه را عوض می‌کنند؛ آن‌ها را در مرحله متناظر اجرا کنید.

این سند راهنمای اجرا است. ساخت PDF به معنی نصب تازه سرور یا انجام پرداخت واقعی نیست. اجرای محلی، تست مرورگر و CI از نصب روی سرور مشتری جدا هستند.

## فهرست مسیر کار

1. معماری و مسئولیت هر بخش
2. سه مخزن و ساختار پوشه‌ها
3. ابزارها، دسترسی‌ها و نام‌گذاری
4. دریافت هسته و اجرای اولین پایلوت
5. تنظیم فروشگاه، محصول و دسترسی‌ها
6. ساخت پروژه مستقل قالب مشتری
7. طراحی صفحات و دریافت اطلاعات سمت سرور
8. شناسنامه بخش‌ها و فرم‌های خودکار ادمین
9. اجرای قالب اختصاصی روی پایلوت
10. ویرایشگر، انتشار و اختصاص قالب
11. سئو و رفتار کش
12. آماده‌سازی سورس و ایمیج قالب
13. ساخت مخزن نصب مشتری
14. آماده‌سازی سرور، DNS و HTTPS
15. نصب واقعی و ساخت اولین مدیر
16. فعال‌سازی قالب اختصاصی در نصب واقعی
17. پرداخت، ارسال و آزمون تحویل
18. مشتری دوم و ارتقای انتخابی
19. بکاپ، بازیابی و بازگشت نسخه
20. عیب‌یابی، چک‌لیست و منابع

## ۱. معماری: دقیقاً چه چیزی می‌سازیم؟

شما یک هسته مشترک توسعه می‌دهید و برای هر مشتری یک نصب مستقل و یک ظاهر اختصاصی تحویل می‌دهید. منطق فروش در بک‌اند Go است؛ ادمین ابزار مدیریت همان هسته است؛ قالب Next.js صفحات فروشگاه را با اطلاعات API می‌سازد. طراحی قالب، منطق محاسبه مبلغ، رزرو موجودی یا احراز هویت را به خودش منتقل نمی‌کند.

برای مثال، فروشگاه پوشاک و فروشگاه لوازم خانگی می‌توانند از یک نسخه بک‌اند و ادمین استفاده کنند. اولی ویژگی سایز و رنگ و راهنمای اندازه دارد؛ دومی توان، ابعاد، گارانتی و جدول مقایسه. ویژگی‌های کالا در داده تعریف می‌شوند و قالب تصمیم می‌گیرد چگونه آن‌ها را نمایش دهد.

### مسیر درخواست مشتری

```text
Customer browser
    |
    v
https://shop.example.com  ->  Caddy
    |                         |
    | page                    | /api/v1/* and /media/*
    v                         v
Next.js storefront  ------->  Go backend
          server API             |
                                 +--> PostgreSQL
                                 +--> Redis
                                 +--> Media / imports
                                 +--> Payment / SMS providers

https://admin.example.com -> Caddy -> Next.js admin
                              \----> Go backend for /api/v1/*
```

مرورگر API را از مسیر `/api/v1` همان دامنه می‌خواند. کامپوننت‌های سروری Next.js در شبکه Docker از `http://backend:8080/api/v1` استفاده می‌کنند. دیتابیس و Redis به اینترنت منتشر نمی‌شوند؛ در فایل استقرار فقط Caddy پورت‌های عمومی وب را باز می‌کند.

### سرویس‌های هر نصب

| سرویس | مسئولیت | داده ماندگار |
| --- | --- | --- |
| `backend` | کاتالوگ، سفارش، قیمت، موجودی، حساب و انتشار قالب | رسانه و فایل‌های ورودی |
| `admin` | پنل مدیریت، محصولات، سفارش‌ها، طراحی و سئو | اطلاعات اصلی در API/DB |
| `storefront` | برنامه Next.js مشتری و HTML سمت سرور | کد قالب و کش قابل بازسازی |
| `postgres` | داده فروشگاه، کاربران، تنظیمات و نسخه‌های محتوا | volume دیتابیس |
| `redis` | داده کمکی عملیات و نشست‌های موقت مربوط به سرویس | volume Redis در نصب واقعی |
| `caddy` | مسیریابی دامنه‌ها و HTTPS | گواهی و تنظیمات Caddy |
| `migrate` | ارتقای ساختار دیتابیس | یک کار موقت در زمان نصب/ارتقا |

این ساختار در حال حاضر نصب مستقل هر فروشگاه است. ساخت یک پنل مرکزی فروش اشتراک، مدیریت همه مشتریان یا دیتابیس چندمستاجری، قابلیت جداگانه‌ای است و صرفاً با افزودن دامنه دوم به همین دیتابیس ایجاد نمی‌شود.

## ۲. سه مخزن را از ابتدا جدا نگه دارید

برای هر مشتری سه مسئولیت وجود دارد. فقط مخزن هسته بین تمام مشتریان مشترک است. دو مخزن دیگر برای هر مشتری ساخته می‌شوند؛ می‌توانید نام‌های پیشنهادی زیر را انتخاب کنید.

```text
commerce-work/
  commerce-platform/       # shared backend, admin, SDK and deployment tools
  acme-theme/              # customer Next.js source, CSS and components
  acme-store/              # customer deployment configuration and image lock
```

| مخزن | چه چیزی داخل آن است؟ | چه زمانی تغییر می‌کند؟ |
| --- | --- | --- |
| `commerce-platform` | بک‌اند، ادمین، قراردادها، SDK، ابزار نصب و قالب‌های مرجع | اصلاح منطق مشترک یا افزودن قابلیت عمومی |
| `acme-theme` | صفحات Next.js، طراحی، تصاویر ثابت، شناسنامه بخش‌ها و Dockerfile قالب | تغییر طراحی و کامپوننت‌های مشتری |
| `acme-store` | Compose، Caddy، دامنه‌ها، اسکریپت نصب و نسخه‌های قفل‌شده | نصب، تغییر نسخه و تنظیم زیرساخت مشتری |

داده واقعی مشتری در دیتابیس و volumeهای نصب است. رمزها در فایل‌های محیط همان نصب نگهداری می‌شوند. مخزن نصب جای نگهداری رمز، فایل dump دیتابیس یا تصویر اطلاعات واقعی مشتری نیست.

### ساختار مخزن هسته

```text
commerce-platform/
  backend/
    cmd/api/               # API process
    cmd/migrate/           # migration runner
    cmd/bootstrap-admin/   # first administrator
    cmd/pilot-seed/        # disposable demo data
    internal/              # business services and HTTP handlers
    migrations_v2/         # ordered SQL migrations
  admin/                   # independent admin application
  storefront-runtime/      # reference Next.js application
  packages/
    storefront-contract/   # shared TypeScript page/theme contract
    next-storefront/       # server rendering and public data SDK
  themes/reference/
  themes/classic/
  contracts/               # OpenAPI and JSON Schema
  deploy/template/         # generated per-store installation files
  docs/
  scripts/
  new-next-storefront      # creates a customer theme repository
  new-store                # creates a deployment repository
  sync-store               # updates managed deployment files
  pilot                    # local disposable demonstration
  compose.pilot.yaml
```

**نتیجه مورد انتظار:** یک اصلاح سفارش یا قیمت در `backend/` انجام می‌شود و بعد انتخاب می‌کنید کدام مشتری نسخه جدید را دریافت کند. تغییر بنر یا CSS مشتری در مخزن قالب همان مشتری انجام می‌شود.

### ساختار داده و رابطه اجزای فروشگاه

دیتابیس را با ساخت دستی جدول‌ها راه‌اندازی نمی‌کنیم؛ migrationهای نسخه هسته این کار را انجام می‌دهند. جدول `schema_migrations` نشان می‌دهد چه فایل‌هایی اعمال شده‌اند. فایل migration اعمال‌شده را برای اصلاح بعدی تغییر ندهید؛ migration جدید اضافه کنید.

| گروه | جدول‌های شاخص | رابطه و مسئولیت |
| --- | --- | --- |
| دسترسی | `users`, `roles`, `permissions`, `user_roles`, `role_permissions` | کاربر از طریق نقش، مجوز عملیات می‌گیرد. |
| کاتالوگ | `products`, `categories`, `brands`, `product_categories` | هر محصول می‌تواند دسته اصلی و ارتباط با دسته‌های دیگر داشته باشد. |
| ویژگی | `attributes`, `attribute_options`, `product_attribute_values` | ویژگی‌ها و مقدارهای محصول، قابل استفاده برای صنف‌های مختلف‌اند. |
| تنوع و مبلغ | `product_variants`, `variant_attribute_values`, `variant_prices` | SKU و ترکیب ویژگی هر تنوع به قیمت خودش وصل است. |
| موجودی | `inventory`, `inventory_reservations`, `inventory_movements` | موجودی، رزرو و گردش کالا در هسته کنترل می‌شوند. |
| سبد و سفارش | `carts`, `cart_items`, `orders`, `order_items` | سبد ورودی خرید است؛ سفارش و اقلامش سابقه ثبت‌شده معامله‌اند. |
| پرداخت و ارسال | `payments`, `payment_events`, `shipments`, `shipment_items` | پرداخت و تحویل به سفارش مرتبط‌اند. |
| محتوا و سئو | `content_pages`, `seo_metadata`, `redirects` | محتوای مدیریتی، متادیتا و انتقال مسیرها نگهداری می‌شوند. |
| قالب | `storefront_templates`, `storefront_releases`, `storefront_themes` | پیش‌نویس، snapshot منتشرشده و شناسنامه نسخه‌دار از هم جدا هستند. |
| انتخاب قالب | `storefront_assignments`, `storefront_template_rules` | اختصاص مستقیم یا قاعده گروه کالا، قالب مناسب را تعیین می‌کند. |
| تازگی داده | `storefront_state` | epoch و شمارنده‌های کش عمومی پس از تغییرات مرتبط تازه می‌شوند. |

این جدول خلاصه مدل است؛ فهرست کامل ستون‌ها و قیود در `backend/migrations_v2/` قرار دارد. اطلاعات قابل مدیریت از API و پنل تغییر می‌کند؛ تغییر مستقیم قیمت یا سفارش در SQL مسیر معمول کار مالک فروشگاه نیست.

## ۳. پیش‌نیازها و اطلاعاتی که باید آماده کنید

برای اجرای فقط پایلوت Docker، Git، Docker Engine یا Docker Desktop، Compose v2، Bash و OpenSSL لازم است. برای طراحی و ساخت قالب، Node.js 24، npm و Python 3 نیز لازم‌اند. توسعه مستقیم بک‌اند به نسخه Go درج‌شده در `backend/go.mod` نیاز دارد؛ در این نسخه `1.27.0` است. روی Windows از محیط سازگار مانند WSL2 برای دستورهای Bash این راهنما استفاده کنید.

```bash
git --version
docker version
docker compose version
docker buildx version
openssl version
node --version
npm --version
python3 --version
```

برای انتشار یا نصب خصوصی، دسترسی GitHub و GHCR نیز آماده باشد. `git clone` با SSH به کلید SSH مجاز نیاز دارد. ساخت و push ایمیج قالب به مجوز نوشتن پکیج و نصب ایمیج خصوصی به مجوز خواندن آن نیاز دارد. `docker login ghcr.io` را روی رایانه سازنده و در صورت نیاز روی سرور نصب اجرا کنید. توکن را در فایل سورس یا دستور قابل اشتراک ننویسید.

### برگه مشخصات هر مشتری

قبل از نصب این اطلاعات را ثبت کنید: نام مشتری، دامنه فروشگاه، دامنه پنل، ایمیل SSL، نام مخزن قالب، نام مخزن نصب، نسخه هسته، آدرس ایمیج قالب، مشخصات سرور، مالک مدیر، روش ارسال، درگاه و سرویس پیامک. نام پروژه Compose را بعد از نصب ثابت نگه دارید؛ volumeها به هویت همان پروژه وابسته‌اند.

در مثال‌های این سند از نام‌های زیر استفاده می‌شود:

```text
Core repository:    amanc1361/commerce-platform
Core version:       v1.0.1
Theme repository:   acme-theme
Deployment repo:    acme-store
Shop domain:        shop.example.com
Admin domain:       admin.example.com
Theme manifest id:  studio
```

## ۴. دریافت کد و اجرای اولین فروشگاه آزمایشی

**محل اجرا: رایانه توسعه، ترمینال Bash.** در این مسیر هنوز سرور مشتری و دامنه لازم نیست.

```bash
mkdir -p commerce-work
cd commerce-work
git clone git@github.com:amanc1361/commerce-platform.git
cd commerce-platform
git checkout v1.0.1
./pilot init
./pilot up
./pilot status
```

اگر SSH تنظیم نیست، مخزن عمومی را می‌توانید با HTTPS دریافت کنید:

```bash
git clone https://github.com/amanc1361/commerce-platform.git
```

دستور `init` فایل `.env.pilot` را با رمزها و کلیدهای تصادفی می‌سازد. `up` ایمیج‌ها را می‌سازد، PostgreSQL و Redis را بالا می‌آورد، مهاجرت‌ها را اجرا می‌کند، داده آزمایشی می‌ریزد و پنل و فروشگاه را اجرا می‌کند. در اولین ساخت، دریافت وابستگی‌ها و ایمیج‌ها ممکن است زمان ببرد.

| نشانی | کاربرد |
| --- | --- |
| `http://localhost:3020/admin-login` | ورود مدیر پایلوت |
| `http://localhost:3021` | فروشگاه نمونه |
| `http://localhost:3021/shop` | فهرست محصولات |
| `http://localhost:3020/api/v1/store-profile` | بررسی API از مسیر پنل |

نام کاربری مدیر پایلوت `pilot-admin` است. رمز مقدار `PILOT_ADMIN_PASSWORD` در `.env.pilot` است. این حساب و محصولات ساختگی برای محیط آزمایشی‌اند؛ نصب واقعی داده یا مدیر پایلوت ندارد. پرداخت این نمونه `mock` است و موفقیت آن به معنی تأیید درگاه واقعی نیست.

```bash
# In commerce-platform
./pilot logs
./pilot down
./pilot up
```

`down` در این اسکریپت volumeها را حذف نمی‌کند. برای مشاهده وضعیت سرویس‌ها از `status` و برای خطا از `logs` استفاده کنید. در آزمایش معمول نیازی به حذف volume یا دیتابیس نیست.

### پایلوت دوم با داده مستقل

```bash
PILOT_ENV_FILE=.env.pilot.home ./pilot init
```

در فایل جدید، نام پروژه و پورت‌ها را عوض کنید و کلیدهای تصادفی ساخته‌شده را نگه دارید:

```dotenv
PILOT_NAME=commerce-pilot-home
PILOT_VERTICAL=home
PILOT_THEME=reference
PILOT_ADMIN_PORT=3022
PILOT_STOREFRONT_PORT=3023
```

```bash
PILOT_ENV_FILE=.env.pilot.home ./pilot up
PILOT_ENV_FILE=.env.pilot.home ./pilot status
```

seed فعلی دو نمونه `apparel` و `home` دارد. این محدودیت داده نمونه است؛ مدل محصول فروشگاه به دو صنف محدود نیست. تغییر صنف روی دیتابیس نمونه‌ای که قبلاً seed شده مجاز نیست؛ برای آزمایش صنف دیگر پایلوت مستقل بسازید.

## ۵. ترتیب تنظیم پنل و ساخت محصولات

بعد از ورود، از «تنظیمات فروشگاه» نام، لوگو، اطلاعات تماس و مشخصات عمومی را تکمیل کنید. سپس دسته‌ها و ویژگی‌های محصول را بسازید، محصول نمونه وارد کنید، تنوع و قیمت را تنظیم کنید و در «موجودی» موجودی قابل فروش ثبت کنید. وقتی داده درست شد، سراغ طراحی صفحه و انتشار بروید.

| مسیر پنل | کار اصلی |
| --- | --- |
| `/admin/store` | مشخصات عمومی و تنظیمات فروشگاه |
| `/admin/products` | محصول، دسته، ویژگی، تنوع و روابط کالا |
| `/admin/inventory` | موجودی، رسید و رهگیری مطابق مدل کالا |
| `/admin/theme-content` | قالب صفحه، بخش‌ها، پیش‌نمایش و انتشار |
| `/admin/seo` | گزارش و اصلاح گروهی سئو |
| `/admin/orders` | سفارش‌ها و ثبت سفارش مدیر |
| `/admin/access` | کاربران، نقش‌ها و مجوزها |
| `/admin/settings` | تنظیم سرویس‌های بیرونی |

### یک نمونه محصول برای شروع

برای یک پیراهن، دسته «پوشاک» بسازید. «جنس پارچه» می‌تواند ویژگی توصیفی باشد و «سایز» یا «رنگ» می‌تواند در تنوع‌ها استفاده شود. برای هر تنوع SKU، قیمت ریالی و موجودی لازم را ثبت کنید. عکس اصلی و تصاویر مرتبط را بارگذاری کنید و وضعیت محصول را برای نمایش عمومی فعال کنید.

برای یک جاروبرقی، همان مدل کاتالوگ را با ویژگی‌هایی مانند توان، وزن، ظرفیت و خدمات گارانتی استفاده کنید. نیازی به جدول دیتابیس جداگانه به نام پیراهن یا جاروبرقی ندارید. اگر منطق فروش جدیدی واقعاً با مدل موجود قابل بیان نبود، آن تغییر باید در هسته تحلیل و پیاده‌سازی شود؛ افزودن یک فیلد نمایشی قالب به‌تنهایی منطق تجاری جدید ایجاد نمی‌کند.

واحد API و دیتابیس مبلغ **ریال** است. اگر قالب تومان نمایش می‌دهد، تبدیل نمایش باید یک‌دست انجام شود و مبلغ ثبت سفارش همچنان بر اساس قرارداد API باشد. قیمت و موجودی نهایی در بک‌اند دوباره کنترل می‌شوند.

حساب مدیر کل را برای تمام کارکنان به اشتراک نگذارید. از «کاربران و دسترسی» برای مسئول کاتالوگ و سفارش نقش مناسب بسازید. نمایش دکمه در رابط جای مجوز سمت سرور را نمی‌گیرد.

## ۶. ساخت مخزن مستقل قالب مشتری

**محل اجرا: رایانه توسعه، پوشه هسته.** مقصد باید پوشه‌ای جدید باشد.

```bash
# In commerce-platform
./new-next-storefront ../acme-theme
cd ../acme-theme
npm install
cp .env.example .env.local
```

این دستور یک مخزن Git مستقل می‌سازد، برنامه مرجع Next.js را منتقل می‌کند، SDK و قرارداد را در قالب فایل tarball داخل `vendor/` می‌گذارد و نمونه studio را اضافه می‌کند. پروژه به مسیر node_modules یا فایل‌های مخزن هسته وابسته نیست. بعد از نصب اول، `package-lock.json` را همراه پروژه ثبت کنید؛ نصب‌های بعدی با `npm ci` انجام می‌شوند.

### ساختار پروژه قالب

```text
acme-theme/
  app/
    page.tsx
    product/[slug]/page.tsx
    category/[slug]/page.tsx
    pages/[slug]/page.tsx
    shop/  cart/  checkout/  account/
    pay-order/[id]/[token]/
    preview/[id]/
    api/commerce/manifest/route.ts
    robots.ts
    sitemap.ts
  components/              # interactive purchase/account widgets
  lib/data.ts              # shared server API client
  lib/themes.ts            # installed component registry
  theme/
    manifest.json
    index.tsx
    product-sections.tsx
    theme.css
  public/                  # local images and fonts
  vendor/                  # packaged SDK dependencies
  scripts/connect-theme.mjs
  Dockerfile
  package.json
  package-lock.json
  .env.example
```

### تنظیم محیط توسعه قالب

چون API پایلوت از مسیر پنل هم در دسترس است، برای طراحی روی میزبان می‌توانید از پورت `3020` استفاده کنید. مقادیر زیر را در `.env.local` قالب بگذارید:

```dotenv
INTERNAL_API_URL=http://localhost:3020/api/v1
PUBLIC_URL=http://localhost:3024
ADMIN_ORIGIN=http://localhost:3020
STOREFRONT_THEME=studio
COMMERCE_ADMIN_API_URL=http://localhost:3020/api/v1
STOREFRONT_VERIFY_URL=http://localhost:3021
```

```bash
# In acme-theme
PORT=3024 npm run dev
```

در زمان طراحی، `http://localhost:3024/shop` را باز کنید. پیش از فعال‌سازی، قالب صفحه منتشرشده در API ممکن است هنوز `classic` باشد؛ نمونه مستقل فقط `reference` و `studio` را نصب کرده است. بنابراین نمایش صفحه اصلی قبل از مرحله ثبت و فعال‌سازی می‌تواند خطای قالب نصب‌نشده بدهد. ترتیب کامل اتصال پایلوت در فصل ۹ آمده است.

اگر قالب را خارج از این محیط طراحی می‌کنید، همین مخزن را به طراح تحویل بدهید. برای قالبی که از قبل وجود دارد، سورس پروژه Next.js، فایل‌های public، نسخه وابستگی‌ها و فهرست بخش‌های قابل مدیریت را تحویل بگیرید. اتصال داده، خرید و شناسنامه روی همان پروژه انجام می‌شود.

## ۷. طراحی صفحات و دریافت داده سمت سرور

طراح می‌تواند Header، Footer، کارت محصول، بنر و سایر بخش‌ها را تغییر دهد. فایل `theme/index.tsx` رجیستری و کامپوننت‌ها و `theme/theme.css` ظاهر را تعیین می‌کنند. تغییر ظاهر مشترک مشتری نباید به ویرایش استایل‌های ادمین نیاز داشته باشد.

خانه، صفحه محصول، دسته و محتوای اصلی را Server Component نگه دارید. متن محصول، مشخصات و لینک‌ها باید در HTML سرور باشند. انتخاب تنوع، تعداد، سبد، ورود و پرداخت می‌توانند Client Component جداگانه داشته باشند. دریافت محتوای اصلی را به `useEffect` منتقل نکنید.

### نقش بسته‌های اتصال

| بسته | مسئولیت |
| --- | --- |
| `@commerce/storefront-contract` | نوع داده سند، بخش، قالب و context |
| `@commerce/next-storefront/server` | دریافت امن داده عمومی، نسخه کش و پیش‌نمایش |
| `@commerce/next-storefront/render` | رندر کامپوننت‌های بخش مطابق سند منتشرشده |
| `@commerce/theme-reference` | پیاده‌سازی نمونه بخش‌های استاندارد |

برای یک پروژه آماده، tarballهای سه بسته اصلی داخل vendor نمونه را منتقل و به dependencies همان پروژه اضافه کنید. نام بسته‌های TypeScript را در `transpilePackages` تنظیمات Next.js قرار دهید. مسیرهای آماده starter مرجع اتصال خرید، احراز هویت و سئو هستند.

```tsx
// Server Component
import {createCommerceStorefront}
  from '@commerce/next-storefront/server';
import {CommerceSections}
  from '@commerce/next-storefront/render';
import {studio} from '@/theme';

const commerce = createCommerceStorefront();

export default async function Home() {
  const [template, store] = await Promise.all([
    commerce.getTemplate('home'),
    commerce.getStore()
  ]);

  return <CommerceSections
    commerce={commerce}
    template={template}
    themes={{studio}}
    context={{store}}
  />;
}
```

صفحات آماده محصول علاوه بر رندر بخش‌ها، جایگاه انتخاب تنوع و خرید، توضیح محصول و JSON-LD را متصل می‌کنند. اگر فقط CSS و ترکیب ظاهری را تغییر می‌دهید، این اتصال‌ها را نگه دارید. یک خرید کامل باید همچنان به API سفارش و کنترل قیمت و موجودی متصل باشد.

### قرارداد مسیرهای فروشگاه

| مسیر | داده و کاربرد |
| --- | --- |
| `/` | قالب منتشرشده خانه و شناسنامه فروشگاه |
| `/shop` | جست‌وجو، دسته و فهرست محصول |
| `/product/[slug]` | اطلاعات و قالب محصول و خرید |
| `/category/[slug]` | اطلاعات دسته و محصولات آن |
| `/pages/[slug]` | صفحه طراحی‌شده منتشرشده |
| `/cart` و `/checkout` | سبد و ثبت سفارش |
| `/account` | حساب مشتری |
| `/preview/[id]` | پیش‌نمایش خصوصی امضاشده |
| `/api/commerce/manifest` | معرفی نسخه و بخش‌های کامپایل‌شده قالب نمونه |

نام مسیرها را بدون بررسی لینک‌ها، canonical، sitemap، بازگشت پرداخت و APIهای وابسته تغییر ندهید. تغییر URL محصول پس از ایندکس‌شدن باید همراه برنامه انتقال نشانی و بررسی لینک‌ها باشد.

## ۸. شناسنامه قالب و فرم‌های خودکار پنل

کد React و CSS در مخزن قالب می‌ماند. شناسنامه JSON فقط اعلام می‌کند چه بخش‌هایی دارید و هر بخش چه فیلدهایی می‌گیرد. بک‌اند شناسنامه را اعتبارسنجی و ثبت می‌کند؛ ادمین فرم همان فیلدها را می‌سازد؛ Next.js کامپوننت هم‌نام را رندر می‌کند.

نمونه زیر یک قالب جدید و یک بخش اختصاصی معرفی می‌کند. این یک مثال آموزشی است؛ شناسنامه کامل studio را در پروژه تولیدشده ببینید.

```json
{
  "id": "acme",
  "version": "1.0.0",
  "label": "Acme custom theme",
  "contract_version": 1,
  "inherits": "commerce:v1",
  "sections": [
    {
      "type": "buying-note",
      "label": "Buying note",
      "kinds": ["product"],
      "fields": [
        {
          "key": "title",
          "label": "Title",
          "type": "text",
          "required": true
        },
        {
          "key": "text",
          "label": "Description",
          "type": "textarea"
        }
      ]
    }
  ]
}
```

```tsx
// Example component registry entry
import {reference} from '@commerce/theme-reference';
import type {Theme} from '@commerce/storefront-contract';

export const acme: Theme = {
  ...reference,
  id: 'acme',
  label: 'Acme',
  sections: {
    ...reference.sections,
    'buying-note': ({section}) => (
      <aside>
        <h2>{section.settings.title}</h2>
        <p>{section.settings.text}</p>
      </aside>
    )
  }
};
```

این دو قطعه به‌تنهایی جای کل فایل‌های starter را نمی‌گیرند. نام export و map نصب‌شده را در `lib/themes.ts` هماهنگ کنید؛ مسیر معرفی شناسنامه در `app/api/commerce/manifest/route.ts` هم باید شناسنامه و registry همین قالب را گزارش کند.

### فیلدها و محدودیت‌های مهم

انواع فعلی فیلد عبارت‌اند از `text`، `textarea`، `image`، `url`، `number`، `select` و `checkbox`. برای عدد می‌توان min/max و برای select فهرست گزینه تعیین کرد. مقدار settings در سند بخش رشته است؛ checkbox به شکل رشته `true` یا `false` ذخیره می‌شود. نمونه‌های تولیدشده همین قرارداد را نشان می‌دهند.

`inherits: commerce:v1` هفت بخش استاندارد را اضافه می‌کند: hero، text، product-grid، product-main، specifications، features و faq. نوع‌های موروثی را با همان نام دوباره در sections شناسنامه تعریف نکنید؛ می‌توانید پیاده‌سازی ظاهری کامپوننت استاندارد را در registry خودتان طراحی کنید و قرارداد فیلدش را حفظ کنید.

هر سند صفحه حداکثر ۴۰ بخش و هر بخش حداکثر ۳۰ مورد block دارد. block فعلی ساختار `id/title/text` دارد؛ این نسخه یک سازنده آزاد فرم تو‌در‌تو با هر نوع ساختار دلخواه نیست. برای قالب محصول، دقیقاً یک بخش نمایان `product-main` لازم است. شناسه بخش و فیلد از حروف انگلیسی، عدد، خط تیره و زیرخط با طول ۱ تا ۸۰ تشکیل می‌شود.

شناسنامه ثبت‌شده در یک `id + version` قابل بازنویسی با محتوای متفاوت نیست. برای تغییر فیلد یا نوع بخش، نسخه جدید بدهید. کد جدید باید بخش‌های صفحات منتشرشده قبلی را هم پشتیبانی کند تا هنگام ارتقا محتوای فعال از کار نیفتد.

اگر شناسه `studio` را به نام مشتری تغییر می‌دهید، شناسه در manifest، `id` قالب، کلید registry در `lib/themes.ts` و مقدار `STOREFRONT_THEME` را هماهنگ تغییر دهید. مسیر معرفی شناسنامه نیز باید export درست را وارد کند.

## ۹. اتصال قالب اختصاصی به پایلوت، با ترتیب کامل

پس از طراحی اولیه و نصب وابستگی‌های قالب، آن را جای سرویس storefront پایلوت قرار دهید. در این روش پورت اصلی فروشگاه همان `3021` می‌ماند؛ لینک‌های پرداخت، رسانه و پیش‌نمایش ادمین هم به همان نشانی اشاره می‌کنند.

**محل اجرا: پوشه `commerce-platform`.** فایل زیر را با نام `compose.external-template.yaml` بسازید:

```yaml
services:
  storefront:
    build:
      context: ../acme-theme
      dockerfile: Dockerfile
    image: commerce-acme-theme:local
    environment:
      STOREFRONT_THEME: studio
```

```bash
# In commerce-platform; the pilot must already be running
pc() {
  docker compose --env-file .env.pilot \
    -f compose.pilot.yaml \
    -f compose.external-template.yaml "$@"
}

pc up -d --no-deps --build storefront
pc ps
```

سپس بررسی کنید سرویس جدید واقعاً کامپوننت‌های خودش را معرفی می‌کند:

```bash
curl -fsS http://localhost:3021/api/commerce/manifest
```

**محل اجرای ثبت شناسنامه: پوشه `acme-theme`.** اطلاعات ورود را در shell همان ترمینال تنظیم کنید. رمز را از فایل خصوصی پایلوت بخوانید و در prompt وارد کنید؛ مقدار واقعی را داخل سورس ننویسید.

```bash
export COMMERCE_ADMIN_API_URL=http://localhost:3020/api/v1
export COMMERCE_ADMIN_USERNAME=pilot-admin
read -rsp 'Pilot admin password: ' COMMERCE_ADMIN_PASSWORD
printf '\n'
export COMMERCE_ADMIN_PASSWORD
export STOREFRONT_VERIFY_URL=http://localhost:3021

npm run commerce:register
npm run commerce:activate

unset COMMERCE_ADMIN_PASSWORD
```

`register` شناسنامه را ثبت می‌کند. `activate` دوباره ثبت را به شکل تکرارپذیر انجام می‌دهد، وجود کامپوننت‌های شناسنامه را در برنامه در حال اجرا بررسی می‌کند و قالب‌های پیش‌فرض را با کنترل revision ذخیره و منتشر می‌کند. این دستور محتوای عمومی پیش‌فرض را تغییر می‌دهد؛ روی پایلوت یا در زمان انتقال برنامه‌ریزی‌شده اجرا شود.

حالا `http://localhost:3021` و یک صفحه محصول را باز کنید و در پنل `3020` به «محتوای قالب» بروید. پیش‌نمایش باید همان قالب مستقل را نشان دهد. پیش از فعال‌سازی، ناسازگاری قالب قبلی classic با registry جدید ممکن است روی خانه خطا بدهد؛ مرحله بررسی معرفی قالب و فعال‌سازی برای رفع همین تغییر نسخه است.

از اینجا به بعد برای بازسازی همین storefront از دستور `pc` با override استفاده کنید. اجرای `./pilot up` به‌تنهایی فایل override را نمی‌خواند و می‌تواند موتور مرجع را دوباره جایگزین کند. برای تغییر CSS در حالت توسعه، سرور `3024` را هم می‌توانید جدا نگه دارید؛ نسخه Docker `3021` فقط پس از build دوباره کد جدید را می‌گیرد.

## ۱۰. ویرایش صفحه، انتشار و قالب گروه محصول

در `/admin/theme-content` ابتدا قالب صفحه را انتخاب کنید. روی بخش در پیش‌نمایش یا در فهرست بخش‌ها کلیک کنید، متن یا تصویر را تغییر دهید و «ذخیره پیش‌نویس» را بزنید. ذخیره پیش‌نویس، نسخه عمومی را تغییر نمی‌دهد. پس از بررسی دسکتاپ و موبایل، انتشار را تأیید کنید.

برای تصویر، بارگذاری یا کتابخانه رسانه را استفاده کنید. برای متن‌های وابسته به داده مانند نام محصول یا دسته، منابع پویای پشتیبانی‌شده را انتخاب کنید. تصویر محصول و توضیح از context همان محصول می‌آیند و لازم نیست برای هر کالا متن ثابت قالب را جداگانه کپی کنید.

### بخش‌های اختصاصی نمونه studio

| بخش | کاربرد | منبع اطلاعات |
| --- | --- | --- |
| راهنمای سایز | جدول و واحد اندازه‌گیری | settings و blockهای همان بخش |
| ویدئو | ویدئوی معرفی با poster و کنترل پخش | نشانی فایل رسانه؛ بدون autoplay |
| مقایسه | قیمت و مشخصات دو محصول | محصول فعلی و slug محصول دوم از API |
| مکمل و پیشنهاد | مکمل، مشابه، جایگزین یا upsell | روابط ثبت‌شده در مدیریت محصول |

برای ویدئو باید فایل معتبر و قابل دریافت با HTTPS یا مسیر رسانه داشته باشید؛ واردکردن نشانی صفحه یک سرویس ویدئویی لزوماً نشانی فایل قابل پخش native نیست. بارگذاری تصویر در ویرایشگر را ابزار عمومی آپلود هر فایل ویدئو فرض نکنید؛ بخش ویدئو فعلی نشانی فایل می‌گیرد.

### اختصاص قالب به گروه کالا

مثلاً یک قالب محصول برای پوشاک و قالب دیگری برای لوازم فنی بسازید و هر دو را منتشر کنید. در تنظیمات قالب محصول، قاعده دسته را انتخاب و مشخص کنید زیر‌دسته‌ها را هم شامل شود یا نه. در قواعد هم‌پوشان، اولویت بالاتر مقدم است. اختصاص مستقیم یک محصول بر قاعده دسته مقدم است و در نبود اختصاص، قالب پیش‌فرض استفاده می‌شود.

برای صفحات اختصاصی، قالب از نوع `page` با key یکتا بسازید و منتشر کنید؛ نشانی آن `/pages/KEY` خواهد بود. پیش‌نمایش امضاشده ۱۵ دقیقه اعتبار دارد و با ذخیره revision جدید، لینک قبلی نامعتبر می‌شود. اگر دو مدیر هم‌زمان ذخیره کنند، خطای ۴۰۹ به معنی نیاز به دریافت نسخه تازه است.

بازگرداندن یک release قبلی در ویرایشگر، آن را به پیش‌نویس می‌آورد. برای فعال‌شدن عمومی باید دوباره منتشر شود. این عملیات با rollback ایمیج Docker یا بازیابی دیتابیس متفاوت است.

## ۱۱. سئو و رفتار کش

در صفحه محصول و دسته، عنوان و توضیح اختصاصی منبع را به‌درستی نگه دارید. الگوی `generateMetadata`، canonical، robots، JSON-LD و sitemap در starter وجود دارد. تغییر طراحی نباید باعث شود این داده‌ها فقط پس از اجرای JavaScript به صفحه اضافه شوند.

| مورد | انتظار |
| --- | --- |
| عنوان و توضیح | متناسب با همان محصول، دسته یا صفحه |
| canonical | دامنه و مسیر صحیح فروشگاه نصب‌شده |
| JSON-LD محصول | نام، قیمت، وضعیت موجودی و URL واقعی |
| تصاویر | تصویر صحیح و متن جایگزین مناسب |
| sitemap | صفحات منتشرشده و قابل ایندکس |
| پیش‌نمایش، حساب و پرداخت | خارج از ایندکس |
| صفحات جست‌وجو و صفحه‌بندی | مطابق سیاست مسیر و canonical starter |

در `/admin/seo` می‌توانید مواردی مانند عنوان یا توضیح اختصاصی خالی، عنوان تکراری، تصویر یا alt ناقص و تنظیم noindex را بررسی کنید. برای اصلاح گروهی، صفحات را انتخاب کنید، الگو را بدهید، پیش‌نمایش قبل/بعد را ببینید و سپس تأیید کنید. در الگو از `{name}` برای نام منبع استفاده می‌شود. فیلد خالی، مقدار فعلی را حفظ می‌کند.

پیش‌نمایش گروهی سئو ۱۰ دقیقه اعتبار دارد و به مدیر ایجادکننده وابسته است. تغییر هم‌زمان اطلاعات باعث توقف اعمال و درخواست پیش‌نمایش تازه می‌شود. این ابزار crawler خارجی یا گزارش Search Console نیست. صفحات طراحی‌شده با builder، سئوی خود را از ویرایشگر تنظیم می‌کنند؛ مرکز گروهی فعلی محصولات، دسته‌ها و صفحات محتوای قدیمی را پوشش می‌دهد.

### کش در این نسخه چگونه کار می‌کند؟

HTML اصلی در هر درخواست سمت سرور ساخته می‌شود. SDK نسخه جاری داده عمومی را می‌گیرد و پاسخ عمومی کاتالوگ یا محتوا را در کش Next نگه می‌دارد. پس از commit تغییرات مرتبط در دیتابیس، نسخه کاتالوگ یا محتوا عوض می‌شود و درخواست بعدی داده نسخه تازه را می‌گیرد. ذخیره صرف پیش‌نویس قالب، محتوای عمومی را تغییر نمی‌دهد.

حساب، سفارش و پیش‌نمایش خصوصی نباید وارد کش عمومی شوند. قیمت و موجودی نهایی هنگام سفارش در بک‌اند بررسی می‌شوند. اگر CDN اضافه کردید، سیاست کش صفحه و API باید با این مدل هماهنگ شود؛ کش طولانی مستقل روی HTML می‌تواند تازگی پاسخ را از بین ببرد.

## ۱۲. آماده‌سازی و انتشار ایمیج قالب

**محل اجرا: رایانه توسعه، پوشه `acme-theme`.** ابتدا build و مسیرهای مهم را بررسی کنید:

```bash
npm ci
npm run typecheck
npm run build
```

### شناسه قالب در صفحات عمومی و خرید

در Dockerfile قالب، در مرحله نهایی `runner` مقدار پیش‌فرض قالب را مشخص کنید. برای نمونه studio این خط را بعد از ENVهای همان مرحله اضافه کنید:

```dockerfile
ENV STOREFRONT_THEME=studio
```

این مقدار برای صفحاتی مانند shop، cart و account مهم است که همیشه سند قالب اختصاصی یک محصول را نمی‌خوانند. اگر شناسه قالب را عوض کردید، این مقدار را هم هماهنگ کنید. Compose تولیدی پایه این متغیر را تعیین نکرده است؛ مقدار داخل ایمیج اختصاصی شما می‌تواند پیش‌فرض همان مشتری باشد. با این کار نیازی به تغییر فایل مدیریت‌شده Compose فقط برای شناسه قالب ندارید.

```bash
# In acme-theme
git add .
git commit -m 'Prepare customer storefront'

docker login ghcr.io
docker buildx build --platform linux/amd64 \
  -t ghcr.io/amanc1361/acme-storefront:1.0.0 \
  --push .
```

نام مالک و پکیج را با حسابی که به آن دسترسی دارید جایگزین کنید. نسخه ایمیج قالب را خودتان مدیریت می‌کنید؛ لازم نیست با نسخه هسته برابر باشد. برای اجرای دوباره همین فرمان، ابتدا تغییرهای موردنظر را ثبت کنید تا معلوم باشد ایمیج از کدام سورس ساخته شده است.

Dockerfile پروژه از `vendor/` و lockfile نصب می‌کند، Next را می‌سازد و خروجی standalone، public و static را تحویل می‌دهد. secrets داخل `.env.local` وارد image نمی‌شوند. API و دامنه واقعی فروشگاه در زمان اجرای کانتینر توسط Compose داده می‌شوند.

ساخت یا تغییر مخزن GitHub قالب می‌تواند از وب‌سایت GitHub انجام شود. بعد remote همان مخزن خصوصی را اضافه و سورس را push کنید. نمونه دستور زیر مستلزم ساخته‌شدن مخزن مقصد است:

```bash
git remote add origin git@github.com:amanc1361/acme-theme.git
git push -u origin main
```

## ۱۳. ساخت مخزن نصب مشتری

برای اولین نصب، می‌توانید ابتدا ایمیج storefront مرجع را انتخاب کنید، فروشگاه را نصب و مدیر و داده را آماده کنید و سپس به قالب اختصاصی منتقل شوید. این روش مرحله نصب زیرساخت را از آماده‌سازی طراحی جدا می‌کند. اگر از ابتدا ایمیج اختصاصی را انتخاب کردید، ثبت و فعال‌سازی شناسنامه پس از نصب نیز باید انجام شود.

**محل اجرا: رایانه توسعه، پوشه `commerce-platform`.**

```bash
./new-store ../acme-store \
  shop.example.com \
  admin.example.com \
  owner@example.com

cd ../acme-store
docker login ghcr.io

# Initial installation with the reference storefront
./store pin ghcr.io/amanc1361/commerce-platform v1.0.1 \
  ghcr.io/amanc1361/commerce-platform-storefront:v1.0.1

git add .
git commit -m 'Configure independent Acme store'
```

`pin` هر سه ایمیج را دریافت می‌کند و digest دقیق آن‌ها را در `store.lock.env` می‌نویسد؛ نصب به tag متغیر یا latest وابسته نمی‌ماند. برای این دستور Docker باید روی همان رایانه در دسترس باشد و حساب رجیستری مجوز دریافت ایمیج‌ها را داشته باشد.

```text
acme-store/
  store                    # installation and operations command
  compose.yaml
  Caddyfile
  store.env                # domains, email and project name
  store.lock.env           # exact image digests; commit this
  .platform-template.sha256
  .env.db                  # generated on server; private
  .env.backend             # generated on server; private
  .store/                  # installation state; private
  backups/                 # database backups; private
```

یک مخزن خصوصی برای `acme-store` بسازید و تنظیمات نصب را به آن بفرستید. فایل‌های خصوصی توسط gitignore کنار گذاشته شده‌اند. نام پروژه در `store.env` بعد از نصب نباید تغییر کند.

```bash
git remote add origin git@github.com:amanc1361/acme-store.git
git push -u origin main
```

## ۱۴. آماده‌سازی سرور، DNS و HTTPS

**محل اجرا: سرور اختصاصی مشتری، با حساب دارای sudo.** قبل از شروع، دسترسی SSH، فضای کافی برای داده و backup، نام دامنه‌ها و دسترسی دریافت ایمیج را آماده کنید. منابع CPU و RAM را با حجم کاتالوگ، ترافیک و اندازه build انتخاب کنید؛ زمان نصب روی سرور، build برنامه‌ها انجام نمی‌شود و ایمیج آماده دریافت می‌شود.

برای سرور تازه Ubuntu 24.04 فاقد Docker، مراحل زیر مخزن رسمی Docker را تنظیم و Engine، Compose و Buildx را نصب می‌کنند. اگر Docker نصب و فعال دارید، ابتدا فقط نسخه و سازگاری آن را بررسی کنید و نصب فعلی را بی‌دلیل عوض نکنید. مرجع این بخش، مستند رسمی Docker است: https://docs.docker.com/engine/install/ubuntu/

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git openssl util-linux
sudo install -d -m 0755 /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg \
  -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

DOCKER_INSTALL_ARCH=$(dpkg --print-architecture)
DOCKER_INSTALL_CODENAME=$(. /etc/os-release; \
  printf '%s' "${UBUNTU_CODENAME:-$VERSION_CODENAME}")

printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu %s stable\n' \
  "$DOCKER_INSTALL_ARCH" "$DOCKER_INSTALL_CODENAME" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io \
  docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
```

بعد از تغییر گروه، از SSH خارج شوید و دوباره وارد شوید تا دسترسی Docker اعمال شود. عضویت در گروه Docker دسترسی مدیریتی بالایی به میزبان می‌دهد؛ این گروه برای حساب‌های مسئول نصب است.

```bash
docker version
docker compose version
docker buildx version
uname -m
```

ایمیج‌های هسته این انتشار برای `linux/amd64` ساخته می‌شوند. اگر سرور ARM دارید، قبل از خرید یا نصب باید انتشار چندمعماری یا build سازگار با آن معماری آماده شود.

### تنظیم DNS

| رکورد | مقدار |
| --- | --- |
| A برای `shop.example.com` | IPv4 سرور مشتری |
| A برای `admin.example.com` | همان IPv4 سرور مشتری |
| AAAA، در صورت استفاده | IPv6 واقعاً فعال همان سرور |

پورت TCP ۸۰ و ۴۴۳ باید به Caddy برسند. اگر Nginx، Apache یا کانتینر دیگری این پورت‌ها را گرفته است، ابتدا مسیریابی مشترک را مشخص کنید؛ این راهنما استقرار مستقیم Caddy روی پورت‌های عمومی را فرض می‌کند. پورت PostgreSQL، Redis و بک‌اند را برای این نصب نیازی نیست عمومی کنید.

صدور و تمدید گواهی SSL برای هر دو دامنه را Caddy انجام می‌دهد. در نصب نخست ساده‌ترین بررسی، پاسخ مستقیم origin با DNS صحیح است؛ افزودن CDN مرحله‌ای جدا با بررسی SSL، کش و callback پرداخت است.

## ۱۵. نصب واقعی و ساخت اولین مدیر

**محل اجرا: سرور مشتری، پوشه‌ای ثابت برای نصب.** مخزن خصوصی استقرار را clone کنید و برای دریافت پکیج‌های خصوصی وارد GHCR شوید.

```bash
mkdir -p ~/stores
cd ~/stores
git clone git@github.com:amanc1361/acme-store.git
cd acme-store
docker login ghcr.io

./store init
./store install
./store check
```

`init` فایل‌های خصوصی دیتابیس و بک‌اند و کلیدهای تصادفی را ایجاد می‌کند. `install` ایمیج‌ها را می‌گیرد، دیتابیس و Redis را اجرا می‌کند، backup اولیه می‌گیرد، migration را اجرا می‌کند، سرویس‌ها را بالا می‌آورد و HTTPS فروشگاه و پنل و API را بررسی می‌کند. اجرای موفق check به معنی تأیید همه مسیرهای خرید و درگاه نیست؛ فقط کنترل پایه سرویس است.

### دستورات عملیاتی Compose با فایل‌های محیط درست

برای گزارش و عملیات مدیریتی، helper زیر را در همان ترمینال و پوشه نصب تعریف کنید:

```bash
dc() {
  docker compose --env-file store.env \
    --env-file .env.db \
    --env-file store.lock.env \
    -f compose.yaml "$@"
}

dc ps
dc logs --tail=100 backend admin storefront caddy
```

اجرای `docker compose` بدون این فایل‌های محیط لزوماً همان تنظیمات `./store` را ندارد. helper فقط برای آسان‌کردن دستورهای همان ترمینال است؛ اسکریپت `store` خودش تنظیمات لازم را می‌خواند.

### روش اول: ساخت مدیر اولیه با نام کاربری

این مسیر برای شروع بدون وابستگی به پیامک مناسب است. باینری فعلی bootstrap این امکان را دارد؛ دستور `./store admin` فقط مسیر مدیر موبایلی را پوشش می‌دهد، بنابراین برای نام کاربری از باینری داخل کانتینر استفاده می‌کنیم.

```bash
# On the customer server, inside acme-store
umask 077
dc exec -T backend /app/bootstrap-admin \
  --username owner-admin > .store/initial-admin-password.txt

cat .store/initial-admin-password.txt
```

فرمان یک رمز تصادفی می‌سازد و در فایل خصوصی می‌نویسد. با نام `owner-admin` و همان رمز از `https://admin.example.com/admin-login` وارد شوید. رمز را در مدیر رمز عبور تحویل مالک دهید و از پنل کاربران آن را تغییر دهید. این فرمان تنها برای اولین مدیر است و اگر قبلاً مدیر وجود داشته باشد متوقف می‌شود؛ برای مدیران بعدی از پنل دسترسی استفاده کنید.

ساخت مدیر نام‌کاربری‌دار، نیاز ورود OTP مشتریان به سرویس پیامک واقعی را برطرف نمی‌کند. اگر ورود مشتریان با پیامک انجام می‌شود، پیش از تحویل سرویس پیامک همان فروشگاه را نیز تنظیم و آزمایش کنید.

### روش دوم: مدیر اولیه موبایلی و OTP

اگر ورود اولیه را موبایلی می‌خواهید، ابتدا سرویس پیامک فروشگاه را تنظیم کنید:

```bash
./store sms
./store upgrade
```

این دستور کلید و نام قالب تأیید کاوه‌نگار را تعاملی می‌گیرد. مالک ابتدا با شماره خودش OTP را دریافت و تأیید کند تا حساب فعال و شماره تأییدشده در همین دیتابیس ساخته شود؛ ورود حساب مشتری در دامنه فروشگاه نیز می‌تواند این مرحله را انجام دهد. سپس روی سرور اجرا کنید:

```bash
./store admin 09123456789
```

شماره را با موبایل واقعی مالک جایگزین کنید و دوباره وارد پنل شوید. اگر مدیر قبلاً وجود دارد، این روش برای دورزدن مدیریت دسترسی نیست و نقش مدیر جدید را از پنل مدیر موجود تعیین کنید.

### بعد از ورود

شناسنامه، منو، اطلاعات تماس، روش ارسال، دسته و کالا را تنظیم کنید. نصب واقعی seed پایلوت، محصول ساختگی یا حساب `pilot-admin` ندارد. پرداخت به‌صورت پیش‌فرض غیرفعال است. تا پیش از انتشار قالب خانه، مسیر `/` می‌تواند صفحه منتشرشده نداشته باشد؛ کنترل نصب برای همین از `/shop` استفاده می‌کند.

## ۱۶. فعال‌سازی قالب اختصاصی روی نصب واقعی

فرض می‌کنیم اکنون فروشگاه با قالب مرجع نصب شده، مدیر ایجاد شده، محصول نمونه واقعی دارید و ایمیج اختصاصی `acme-storefront:1.0.0` آماده دریافت است. ابتدا نسخه نصب مشتری را به ایمیج اختصاصی تغییر دهید.

**روی رایانه توسعه، داخل مخزن `acme-store`:**

```bash
./store pin ghcr.io/amanc1361/commerce-platform v1.0.1 \
  ghcr.io/amanc1361/acme-storefront:1.0.0

git add store.lock.env
git commit -m 'Use Acme customer storefront'
git push
```

**روی سرور، داخل همان پوشه نصب قبلی:**

```bash
git pull --ff-only
./store upgrade
./store check
```

اکنون کد قالب جدید اجرا می‌شود، اما سند قالب‌های قبلی هنوز ممکن است سبک مرجع را انتخاب کنند. در مخزن سورس قالب روی رایانه توسعه، شناسنامه را با دسترسی مدیر همان مشتری ثبت و فعال کنید. پس از نصب کد، endpoint زیر باید نسخه صحیح را گزارش کند:

```bash
curl -fsS https://shop.example.com/api/commerce/manifest
```

```bash
# On developer machine, in acme-theme
export COMMERCE_ADMIN_API_URL=https://admin.example.com/api/v1
export COMMERCE_ADMIN_USERNAME=owner-admin
read -rsp 'Store admin password: ' COMMERCE_ADMIN_PASSWORD
printf '\n'
export COMMERCE_ADMIN_PASSWORD
export STOREFRONT_VERIFY_URL=https://shop.example.com

npm run commerce:register
npm run commerce:activate

unset COMMERCE_ADMIN_PASSWORD
```

برای مدیر فقط OTP، به‌جای نام کاربری/رمز می‌توانید از `COMMERCE_ADMIN_TOKEN` خصوصی نشست مدیر دارای دسترسی لازم استفاده کنید. توکن نباید داخل bundle مرورگر یا مخزن قالب ثبت شود. ثبت manifest دسترسی `settings.write` و ذخیره/انتشار سند دسترسی `content.write` می‌خواهد.

پیش از فعال‌سازی روی فروشگاه دارای ترافیک، سازگاری بخش‌های قالب قبلی را در نسخه جدید حفظ و انتقال را در staging بررسی کنید. activation قالب‌های پیش‌فرض را به نسخه جدید اشاره می‌دهد؛ قالب‌های اختصاصی دیگر و قواعد خاص آن‌ها را هم در پنل بررسی کنید. نام دامنه و `ADMIN_ORIGIN` و `ADMIN_STOREFRONT_URL` در Compose باید به همین دو دامنه واقعی اشاره کنند.

## ۱۷. پرداخت، ارسال و معیار تحویل

در «تنظیمات سرویس‌ها» درگاه همان مشتری را تنظیم کنید. شناسه پذیرنده و اطلاعات اتصال باید متعلق به حساب مشتری باشد. آدرس عمومی سایت، callback و دسترسی سرویس بیرونی را با شرایط همان ارائه‌دهنده بررسی کنید. مشخصات سرویس بیرونی می‌تواند تغییر کند؛ تأیید قرارداد و حساب واقعی بخشی از راه‌اندازی هر مشتری است.

در «تنظیمات فروشگاه» روش‌های ارسال، هزینه پایه و شرایط مرتبط را تنظیم کنید. در API مبالغ ریالی‌اند. با تغییر نشانی مشتری یا جمع سبد، گزینه و مبلغ ارسال باید از API دوباره محاسبه شود. نمایش یک مبلغ ثابت در قالب جای محاسبه معتبر بک‌اند را نمی‌گیرد.

### آزمون خرید واقعی پیش از تحویل

1. یک محصول ساده و یک محصول دارای تنوع را بررسی کنید؛ قیمت و موجودی با پنل برابر باشند.
2. حساب مشتری بسازید، نشانی ثبت کنید و روش ارسال را انتخاب کنید.
3. کالا را به سبد اضافه کنید، تعداد را تغییر دهید و محدودیت موجودی را بررسی کنید.
4. مبلغ، تخفیف و هزینه ارسال را با پاسخ API تطبیق دهید.
5. یک پرداخت واقعی کم‌مبلغ و یک مسیر انصراف/شکست را مطابق سیاست پذیرنده بررسی کنید.
6. بازگشت از درگاه باید به دامنه همان مشتری برسد و سفارش تکراری ایجاد نشود.
7. سفارش باید در حساب مشتری و پنل دیده شود و تغییر وضعیت و موجودی درست باشد.
8. ثبت سفارش مدیر و لینک پرداخت، مرجوعی و کیف پول را اگر در قرارداد مشتری فعال‌اند، جدا آزمایش کنید.
9. در موبایل، انتخاب تنوع، فرم نشانی، پیام خطا و دکمه پرداخت قابل استفاده باشند.
10. عنوان، canonical و مشخصات محصول با JavaScript خاموش هم قابل مشاهده باشند.

در پایلوت پرداخت mock و پیامک console است. این دو را شاهد موفقیت سرویس بیرونی واقعی در نظر نگیرید. وضعیت پرداخت، شماره سفارش، مبلغ و نتیجه callback واقعی باید در همان نصب مشتری بررسی شوند.

## ۱۸. مشتری دوم و ارتقای انتخابی

برای مشتری دوم، دو مخزن جدید مانند `beta-theme` و `beta-store` بسازید، دامنه و سرور و کلیدهای مستقل بدهید و همین مراحل را تکرار کنید. هر نصب با `new-store` نام پروژه مخصوص دامنه خودش را می‌گیرد. دو فروشگاه را به یک volume یا دیتابیس واقعی مشترک اشاره ندهید.

انتشار قابلیت مشترک در مخزن هسته یک بار انجام می‌شود؛ نصب آن روی مشتریان انتخابی است. تغییر محتوای یک بنر از پنل build نمی‌خواهد. تغییر React/CSS، ایمیج قالب جدید می‌خواهد. تغییر منطق سفارش یا API، نسخه هسته جدید می‌خواهد. تغییر شناسنامه، نسخه manifest جدید و کد سازگار قالب می‌خواهد.

### بررسی کد پیش از انتشار

برای فرانت، از ریشه هسته این بررسی‌ها را انجام دهید؛ وابستگی‌های ادمین جدا نصب می‌شوند:

```bash
# In commerce-platform
npm ci
npm run typecheck:storefront
npm run build:storefront

cd admin
npm ci
npm test
npm run build
cd ..
```

برای بک‌اند، `scripts/test-backend.py` تست واحد، نصب تازه، migration تکراری، rollback مرحله خراب، ارتقای داده قبلی و تست بسته‌ها را در دیتابیس‌های موقت جدا اجرا می‌کند. Node برای این دستور لازم نیست، ولی Python و Go نسخه پروژه و یک PostgreSQL آزمایشی با اجازه ساخت دیتابیس لازم‌اند. نمونه زیر یک PostgreSQL مجزا برای همین کار می‌سازد:

```bash
# In commerce-platform; use a new test container name and free port
COMMERCE_TEST_DB_PASSWORD=$(openssl rand -hex 24)
docker run -d --name commerce-tests-postgres \
  -e POSTGRES_PASSWORD="$COMMERCE_TEST_DB_PASSWORD" \
  -p 127.0.0.1:55446:5432 postgres:18-alpine

# Continue after this reports accepting connections.
docker exec commerce-tests-postgres pg_isready -U postgres

DATABASE_URL="postgres://postgres:$COMMERCE_TEST_DB_PASSWORD@127.0.0.1:55446/postgres?sslmode=disable" \
COMMERCE_TEST_POSTGRES_CONTAINER=commerce-tests-postgres \
python3 scripts/test-backend.py

# Remove only this disposable test container after the checks.
docker rm -fv commerce-tests-postgres
unset COMMERCE_TEST_DB_PASSWORD
```

اگر pg_isready هنوز آماده نبود، کمی بعد دوباره همان بررسی را اجرا کنید و سپس تست را شروع کنید. آدرس production را به این اسکریپت ندهید. تست مرورگر نیز روی پایلوت اجرا می‌شود و محتوای آزمایشی تغییر می‌دهد؛ فایل‌های `admin/e2e/` و متغیرهای لازم در `docs/pilot.md` توضیح داده شده‌اند.

### انتشار نسخه جدید هسته

مثال زیر برای نسخه آینده است؛ تگ موجود `v1.0.1` را دوباره نسازید یا جابه‌جا نکنید. از branch کاری تغییر بدهید، تست و بازبینی کنید و سپس به main برسانید.

```bash
# In commerce-platform, after changes are committed
git push origin main
git tag -a v1.0.2 -m 'Describe the release'
git push origin v1.0.2
```

GitHub Actions بک‌اند، ادمین، موتور storefront و نصب/build قالب مستقل را بررسی می‌کند. تنها پس از موفقیت همه آن‌ها، job انتشار ایمیج‌های backend، admin و storefront را در GHCR می‌سازد. قبل از نصب نسخه جدید، موفقیت اجرای **همان تگ و SHA** را در Actions بررسی کنید.

### ارتقای یک مشتری با حفظ قالب فعلی

```bash
# On developer machine, inside acme-store
FRONT=$(sed -n 's/^STOREFRONT_IMAGE=//p' store.lock.env)
./store pin ghcr.io/amanc1361/commerce-platform v1.0.2 "$FRONT"
git add store.lock.env
git commit -m 'Upgrade shared core to v1.0.2'
git push
```

```bash
# On the customer server, in the existing install directory
git pull --ff-only
./store upgrade
./store check
```

برای تغییر فقط قالب، نسخه هسته را ثابت بگذارید و image قالب جدید را به `pin` بدهید. برای دریافت تغییرهای ابزار نصب و Caddy/Compose از checkout نسخه موردنظر هسته استفاده کنید:

```bash
# In the chosen commerce-platform checkout
./sync-store ../acme-store
```

تغییرها را در مخزن نصب بازبینی و ثبت کنید. اگر فایل‌های مدیریت‌شده نصب را دستی عوض کرده باشید، sync متوقف می‌شود تا آن تغییرها را آگاهانه ادغام کنید. نام پروژه Compose و فایل‌های خصوصی نصب را هنگام ارتقا ثابت نگه دارید.

## ۱۹. بکاپ، بازیابی و بازگشت نسخه

### چه چیزهایی باید پشتیبان داشته باشند؟

پشتیبان دیتابیس تنها بخشی از بازیابی فروشگاه است. موارد زیر را برای هر مشتری جدا و خارج از همان سرور نگه دارید: dump دیتابیس، رسانه‌ها، فایل‌های ورودی موردنیاز، فایل‌های `.env.db` و `.env.backend`، وضعیت `.store/`، `store.env` و `store.lock.env` و اطلاعات لازم Caddy. کلید `SETTINGS_ENCRYPTION_KEY` برای خواندن تنظیمات رمزگذاری‌شده سرویس‌ها لازم است.

```bash
# On customer server, inside acme-store
./store backup
ls -lh backups
```

این دستور custom dump PostgreSQL می‌سازد و فهرست آرشیو را با pg_restore بررسی می‌کند. بررسی فهرست، جای آزمایش restore واقعی را نمی‌گیرد. بکاپ‌های خصوصی و رمزها را در Git نگذارید و محل offsite و نگهداری نسخه‌های قدیمی را متناسب با مشتری تعیین کنید. اسکریپت فعلی به‌تنهایی سرویس بکاپ offsite زمان‌بندی‌شده راه نمی‌اندازد.

### نمونه بکاپ volume رسانه روی سرور

ابتدا helper `dc` فصل نصب را در پوشه نصب تعریف کنید. برای هماهنگی دیتابیس و فایل‌ها، در بازه‌ای که نوشتن متوقف شده یا با روش snapshot هماهنگ بکاپ بگیرید. نمونه زیر فقط volume رسانه را آرشیو می‌کند:

```bash
# In acme-store, with dc() already defined
mkdir -p backups
BACKUP_STAMP=$(date -u +%Y%m%dT%H%M%SZ)
BACKEND_CONTAINER=$(dc ps -q backend)

docker run --rm \
  --volumes-from "$BACKEND_CONTAINER":ro \
  -v "$PWD/backups:/backup" \
  alpine:3.21 \
  tar -czf "/backup/media-$BACKUP_STAMP.tar.gz" -C /data/media .
```

به همین شکل `/data/imports` و فایل‌های خصوصی و وضعیت نصب را در برنامه بکاپ بگنجانید. آرشیوهای حساس را با دسترسی محدود و انتقال/نگهداری متناسب محافظت کنید. برای گواهی‌ها و تنظیمات Caddy نیز snapshot یا پشتیبان volumeهای آن را داشته باشید.

### تمرین بازیابی دیتابیس در محیط مستقل

مسیر قابل اتکا این است که روی یک نصب staging یا سرور بازیابی، همان فایل‌های تنظیمات، نسخه‌ها و رسانه را آماده و dump را ابتدا در دیتابیس خالیِ مجزا restore کنید. PostgreSQL و ابزار restore را سازگار با نسخه backup انتخاب کنید. از restore آزمایشی روی دیتابیس فعال مشتری استفاده نکنید.

برای تمرین، روی سرور یا پروژه staging مستقل، فایل‌های نصب و lock نسخه انتخاب‌شده را آماده و دامنه و نام پروژه را برای staging مشخص کنید. قبل از نصب کامل، فقط PostgreSQL را بالا بیاورید. helper فصل ۱۵ را در پوشه همین staging تعریف کنید؛ هیچ‌یک از فرمان‌های زیر در پوشه production اجرا نمی‌شود.

```bash
# STAGING ONLY: independent project and empty database
./store init
# Define dc() from chapter 15 in this staging directory.
dc up -d --wait postgres

# Copy the chosen dump into this staging backups/ directory.
dc exec -T postgres sh -ec \
  'pg_restore --exit-on-error --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  < backups/db-CHOSEN.dump

# Inspect the restored schema version before starting the application.
dc exec -T postgres sh -ec \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT max(version) FROM schema_migrations"'
```

اگر نسخه انتخاب‌شده به migration جدید نیاز دارد، پس از بررسی dump و روی همین staging از کار migrate استفاده کنید:

```bash
# STAGING ONLY; PostgreSQL must already be ready
dc run --rm --no-deps migrate
```

رسانه را هم به volume همان staging برگردانید. نمونه زیر یک کانتینر موقت backend با entrypoint شل می‌سازد تا فایل‌ها را استخراج کند؛ فرآیند API را اجرا نمی‌کند. ابتدا آرشیو انتخاب‌شده و معتبر خودتان را در backups قرار دهید:

```bash
# STAGING ONLY; restore the matching media snapshot
dc run --rm --no-deps -T --entrypoint sh backend \
  -ec 'tar -xzf - -C /data/media' \
  < backups/media-CHOSEN.tar.gz
```

برای راه‌اندازی کامل نسخه بازیابی‌شده، کلیدهای معتبر تنظیمات رمزگذاری‌شده و سایر داده‌های ماندگار هم لازم‌اند. پیش از روشن‌کردن backend روی نسخه‌ای از داده واقعی، سرویس‌های پرداخت، پیامک و کارهای در صف را برای staging بررسی و ارتباط با سرویس واقعی را محدود کنید؛ restore دیتابیس می‌تواند تنظیمات و صف عملیات قبلی را هم برگرداند. پس از آماده‌سازی این تنظیمات، فعال‌سازی برنامه و آزمون حساب، سفارش و رسانه را در همان staging انجام دهید.

دستور `./store install` قبلاً جدول‌ها را می‌سازد؛ بنابراین دیتابیس نصب‌شده و دارای schema را «دیتابیس خالی» فرض نکنید. برای restore اولیه، می‌توان سرویس postgres را جدا بالا آورد، dump را به دیتابیس خالی آن برگرداند و بعد مهاجرت و فعال‌سازی را از مسیر نصب اجرا کرد. این فرایند باید با backup واقعی همان مشتری در staging تمرین شود.

### rollback برنامه با restore داده یکی نیست

```bash
# On customer server, inside existing acme-store
./store rollback
./store check
```

rollback ایمیج‌های نصب موفق قبلی را فعال و فایل قفل محلی را با آن هماهنگ می‌کند. داده دیتابیس را به زمان قبل برنمی‌گرداند. اگر migration با نسخه قبلی ناسازگار باشد، برگشت ایمیج کافی نیست و برنامه بازیابی هماهنگ دیتابیس و رسانه لازم است. فایل قفل نسخه برگشته را بعداً در مخزن نصب هم ثبت کنید تا با ارتقای بعدی ناخواسته نسخه خراب برنگردد.

بازگشت محتوای صفحه از تاریخچه ویرایشگر، تغییر نسخه قالب Docker و بازیابی کل دیتابیس سه عملیات جدا هستند. پیش از انتخاب، مشخص کنید خرابی مربوط به کدام لایه است.

## ۲۰. عیب‌یابی و چک‌لیست تحویل

### خطاهای متداول

| علامت | بررسی پیشنهادی |
| --- | --- |
| خطای `Theme is not installed` | شناسه سند با registry برنامه اجراشده یکی نیست؛ image و manifest را تطبیق دهید. |
| خطای ۴۰۹ در ثبت manifest | همین id/version با محتوای دیگری ثبت شده؛ نسخه جدید بدهید. |
| خطای ۴۰۹ هنگام ذخیره | revision یا پیش‌نمایش قدیمی است؛ اطلاعات تازه بگیرید. |
| پیش‌نمایش iframe نمایش داده نمی‌شود | `ADMIN_ORIGIN`، `ADMIN_STOREFRONT_URL`، HTTPS و مبدأ واقعی پنل را تطبیق دهید. |
| ورود کار می‌کند ولی پنل بسته است | نقش و مجوز کاربر را در بک‌اند بررسی کنید. |
| bootstrap مدیر متوقف می‌شود | مدیر قبلاً وجود دارد یا حساب موبایلی هنوز تأیید نشده؛ پیام دقیق فرمان را بخوانید. |
| صفحه خانه نصب تازه ۴۰۴ است | قالب خانه هنوز منتشر نشده؛ `/shop` و انتشار builder را بررسی کنید. |
| قالب جدید در سبد قدیمی است | مقدار `STOREFRONT_THEME` در مرحله runner ایمیج اختصاصی را بررسی کنید. |
| API میزبان Docker جواب نمی‌دهد | `backend` نام داخلی شبکه کانتینر است؛ روی میزبان از API دامنه یا proxy پنل استفاده کنید. |
| SSL ساخته نمی‌شود | رکورد A/AAAA، دسترسی ۸۰/۴۴۳، پورت اشغال و لاگ Caddy را بررسی کنید. |
| سفارش به دامنه دیگری برمی‌گردد | دامنه store.env، APP_ORIGIN و PUBLIC_API_URL همان نصب را تطبیق دهید. |
| نصب بعد از تغییر نام پروژه داده ندارد | نام پروژه یا پوشه نصب عوض شده و volume دیگری انتخاب شده است؛ هویت نصب قبلی را بازیابی کنید. |
| migration خطا می‌دهد | لاگ همان migration و نسخه DB را بررسی کنید؛ فایل اعمال‌شده قبلی را بازنویسی نکنید. |
| کش پس از تغییر قدیمی است | نسخه داده، image فعال، cache CDN و مسیر عمومی/خصوصی درخواست را بررسی کنید. |

```bash
# On customer server, in acme-store with dc() defined
dc ps
dc logs --tail=150 backend
dc logs --tail=150 storefront
dc logs --tail=150 admin
dc logs --tail=150 caddy
./store check
```

لاگ خطای داخلی را به مشتری نهایی یا صفحه عمومی منتقل نکنید؛ پیام کاربر و جزئیات فنی لازم برای پشتیبانی را جدا نگه دارید. هنگام ارسال لاگ برای بررسی، توکن، رمز و اطلاعات شخصی مشتری را حذف کنید.

### معیار پایان کار یک مشتری

1. مخزن قالب و مخزن نصب مشخص و سورس و lockfileها ثبت شده‌اند.
2. نسخه هسته و digest سه ایمیج در `store.lock.env` معلوم‌اند.
3. دامنه فروشگاه و پنل HTTPS معتبر و check موفق دارند.
4. حساب مدیر مالک و نقش کارکنان تنظیم شده‌اند.
5. محصول، تنوع، قیمت ریالی، موجودی و تصاویر صحیح‌اند.
6. قالب‌های خانه، محصول و دسته منتشر و قواعد گروه کالا بررسی شده‌اند.
7. مراحل خرید، ارسال، پرداخت و بازگشت واقعی بررسی شده‌اند.
8. SEO، canonical، robots، sitemap و نمایش بدون JavaScript بررسی شده‌اند.
9. موبایل، صفحه خطا، فرم‌ها و پیام‌های اعتبارسنجی قابل استفاده‌اند.
10. backup خارج سرور، کلیدهای بازیابی و تمرین restore ثبت شده‌اند.
11. روش ارتقا، rollback، مسئول پشتیبانی و دسترسی سرور تحویل شده‌اند.

### تقسیم کار پیشنهادی

**شما یا مسئول محصول:** مشخصات مشتری، منطق فروش، دسته‌ها، ویژگی‌های کالا، محتوای اولیه و تأیید طراحی را تعیین می‌کنید. **طراح/توسعه‌دهنده قالب:** صفحات و CSS، بخش‌های اختصاصی، manifest، اتصال SSR و مسیرهای خرید را تحویل می‌دهد. **مسئول هسته:** API، مجوز، قیمت، موجودی، سفارش و migration را مدیریت می‌کند. **مسئول استقرار:** سرور، DNS، SSL، image lock، backup و آزمون نصب را اجرا می‌کند. این نقش‌ها می‌توانند یک نفر باشند، اما مسئولیت‌ها باید روشن بمانند.

### منابع و فایل‌های مرجع

مخزن هسته: https://github.com/amanc1361/commerce-platform

قرارداد API: `contracts/openapi.yaml` و `contracts/storefront.openapi.json`.

قرارداد سند و شناسنامه: `contracts/storefront.schema.json` و `contracts/theme-manifest.schema.json`.

راهنمای قالب: `docs/external-next-template.md`. راهنمای پایلوت: `docs/pilot.md`. شرح اعتبارسنجی‌های انجام‌شده: `docs/validation.md`.

منبع اصلی دستورهای عملیاتی این سند، فایل‌های واقعی `pilot`، `new-store`، `sync-store`، `deploy/template/store`، Compose و Caddy همین پروژه است. نصب رسمی Docker روی Ubuntu: https://docs.docker.com/engine/install/ubuntu/ . وضعیت انتشار هر نسخه از اجرای متناظر GitHub Actions همان مخزن بررسی می‌شود.

اگر نسخه هسته یا اسکریپت‌ها را تغییر دادید، دستورهای اجرایی و محدوده امکانات این سند را با همان نسخه تطبیق دهید. نمونه محلی، موفقیت CI و نصب واقعی هرکدام شاهد یک لایه مشخص هستند؛ نتیجه یک لایه جای بررسی لایه دیگر را نمی‌گیرد.
