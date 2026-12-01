# بررسی محلی پایلوت

بررسی‌ها در ۲۰۲۶-۱۱-۲۸ انجام شدند. این نتایج مربوط به محیط‌های آزمایشی مستقل و خروجی production محلی هستند؛ نصب روی سرور مشتری، TLS و درگاه خارجی بررسی نشده‌اند.

- تمام تست‌های واحد Go پاس شدند.
- نصب تازه، تکرار مهاجرت و ارتقا از مهاجرت ۳۵ تا ۴۸ بررسی شدند. قیمت و موجودی رکورد قبلی حفظ شدند.
- مهاجرت عمداً خراب شامل COMMIT میانی، هیچ جدول یا شماره نسخه نیمه‌کاره باقی نگذاشت. اصلاح فایل و اجرای مجدد موفق بود.
- تست‌های ۹ بسته متصل به PostgreSQL، هرکدام با دیتابیس مجزا، پاس شدند.
- ذخیره هم‌زمان دو مدیر، تفکیک پیش‌نویس و انتشار، دسترسی فقط‌خواندنی، توکن پیش‌نمایش، بازگرداندن نسخه و حذف صفحه noindex از منبع sitemap بررسی شدند.
- ۱۱ تست واحد ادمین، TypeScript و build ادمین و storefront پاس شدند.
- دو فروشگاه پوشاک و خانه با دیتابیس و کلیدهای جدا و همان خروجی standalone اجرا شدند. کاتالوگ و توکن دسترسی و دامنه robots/sitemap از هم جدا ماندند.
- چهار تست مرورگر واقعی در دسکتاپ و موبایل، مسیر ویرایش/پیش‌نمایش/انتشار/بازگردانی و جداسازی دو فروشگاه را بررسی کردند. محتوا و مشخصات محصول با JavaScript خاموش قابل مشاهده بودند.
- دو تست دیگر همان مسیر ویرایشگر، همراه با بارگذاری و دریافت تصویر واقعی، را روی بسته Docker بررسی کردند.
- Docker imageهای backend/admin/storefront ساخته و Compose پایلوت نصب و چندبار بدون حذف داده اجرا شد.
- ساخت مخزن نمونه با `new-store` و همگام‌سازی با `sync-store` و نحو اسکریپت‌ها بررسی شدند. انتشار تصویر در رجیستری یا نصب HTTPS مشتری انجام نشده است.

نمونه قابل بازبینی با فایل محیط `.env.pilot.validation` و نام پروژه `commerce-pilot-validation` روی پنل پورت ۳۰۳۰ و فروشگاه پورت ۳۰۳۱ نگه داشته شده است. فایل محیط در Git نیست. نام کاربری `pilot-admin` و رمز در همان فایل محیط است. داده‌های این نمونه ساختگی و پرداخت mock هستند. سرویس‌های موقت جداگانه تست‌ها جمع شده‌اند.

برای تکرار بررسی دیتابیس از `scripts/test-backend.py` و برای راه‌اندازی نمونه تازه از [راهنمای پایلوت](pilot.md) استفاده کنید. کدهای اصلی دایسون تغییر نکرده‌اند. وضعیت commit و push در تحویل نهایی و SHA مخزن مشخص می‌شود.

## قالب بیرونی، مرکز سئو و کش (تکمیل بعدی همان روز)

- نصب تازه، تکرار migration، rollback فایل خراب، ارتقای ۳۵ تا ۴۹ و تست‌های هر ۹ بسته PostgreSQL با دیتابیس‌های موقت مجزا دوباره پاس شدند.
- ثبت شناسنامه با دسترسی تنظیمات، تکرار بی‌اثر ثبت، منع تغییر نسخه ثبت‌شده، فیلدهای سفارشی، محدودیت نوع صفحه، قواعد دسته و زیر‌دسته بررسی شدند.
- تست دیتابیس ثابت کرد شمارنده کش پیش از commit و پس از rollback تغییر نمی‌کند و در یک تراکنش چندتغییری، هر گروه یک‌بار افزایش پیدا می‌کند.
- پیش‌نمایش سئو، منع دسترسی کاربر عادی، تشخیص ویرایش هم‌زمان، حفظ مقدار قبلی در conflict و تکرار امن اعمال یک plan پاس شدند.
- ۱۱ تست واحد ادمین، TypeScript و build نهایی ادمین و موتور Next پاس شدند.
- `new-next-storefront` مخزن `/home/amanc/app/dyson/commerce-studio-demo` را بیرون از workspace هسته ساخت. نصب npm و build production آن، با tarballهای SDK در vendor خود پروژه، موفق بود.
- imageهای `commerce-platform-storefront:next-validation` و `commerce-studio-demo:validation` ساخته شدند. Docker قالب مستقل با npm ci، بدون دسترسی به فایل‌های هسته، بیلد شد.
- کانتینر قالب مستقل روی پورت ۳۰۴۴ با API زمان اجرا راه افتاد. HTML محصول، بخش اختصاصی، Product JSON-LD، canonical و robots/sitemap با نشانی زمان اجرا بررسی شدند.
- تست مرورگر دسکتاپ و موبایل روی build production ادمین و قالب مستقل پاس شد: فیلد انتخاب و checkbox اختصاصی، ذخیره، پیش‌نمایش، انتشار، نمایش بدون JavaScript، پیش‌نمایش/اعمال گروهی سئو و تغییر title در HTML تازه. عرض صفحه و تصاویر واقعی بررسی شدند؛ نمایش سئو در موبایل به کارت تبدیل شد.

محیط جدید آزمایشی: پنل `http://localhost:3040/admin-login`، فروشگاه مستقل `http://localhost:3043` و همان قالب در Docker `http://localhost:3044`. داده‌ها ساختگی، پرداخت mock و رمز مدیر در `.env.next-validation` خارج Git است. محیط قبلی ۳۰۳۰/۳۰۳۱ حفظ شده است. مخزن اصلی دایسون در backend و frontend همچنان clean است.

این بررسی‌ها نصب روی سرور مشتری یا پرداخت خارجی را تأیید نمی‌کنند. انتشار سورس به remote با انتشار تگ و image در GHCR و نصب واقعی مشتری مرحله‌های جدا هستند. نتیجه CI راه‌دور باید با SHA مربوط به push بررسی شود.

تکرار مجموعه کامل با PostgreSQL ۱۸ و مسیر واقعی psql میزبان نیز موفق بود. خطای نخست CI مربوط به اتصال ابزار تست بود: URI در PGDATABASE به اتصال موردنظر تبدیل نمی‌شد؛ اسکریپت اکنون `psql --dbname URI` را صریح به‌کار می‌برد. سئوی اختصاصی دسته نیز در API عمومی، metadata سمت سرور و فیلتر canonical/noindex در sitemap متصل شد.

نمونه studio نسخه ۱.۱، ویدئو، مقایسه قیمت/مشخصات دو محصول و پیشنهادهای مکمل را هم دارد. دو تست دیگر دسکتاپ/موبایل، رندر بدون JavaScript مقایسه و مکمل، حضور کنترل ویدئو بدون preload و حذف مکمل از HTML تازه پس از تغییر روابط را پاس کردند. پخش فایل ویدئوی واقعی در این تست بررسی نشده است. مهاجرت ۵۰ تغییر روابط محصولات را وارد نسخه کش می‌کند. نمونه نهایی مستقیماً از خروجی standalone و فایل‌های public/static خودش نیز اجرا شد.


## SDK 0.2.0 and theme import implementation (2026-12-01)

Implemented the shared customer browser client/models, developer-owned content bindings,
SEO helpers, source packager, theme import API, persistent queue and host deployment worker.
Admin changes are scoped to a collapsible importer using existing panel variables.
Migration 052 adds imports and worker heartbeat; 053 repeats an idempotent data repair
for stores that used an older overlay's conflicting migration number 051.

Per the owner's restriction, no tests, typechecks, builds, CLI packaging, database migrations,
worker installation, container changes or live activation were executed for this change.
Only source review and Go formatting were performed. Prior validation results do not validate
this implementation. No performance benchmark or rendered UI verification was performed.
The currently published application images do not contain this feature. A new core image
release, installation upgrade and host worker setup are required before using the importer.
See `docs/theme-package.md` for precise installation prerequisites and limitations.


## v1.1.1 publication and actual local upgrade (2026-12-01)

- Release run 46583065216 built/published backend, admin, storefront and the standalone
  source starter. Anonymous GHCR metadata matched the v1.1.1 source revision.
- Took a database dump and private deployment snapshot before upgrading the local installation.
- Applied migrations 052 and 053; upgraded backend/admin; kept the exact existing independent
  Banizhe storefront image digest. Product/user/order/template counts were unchanged.
- Installed the new host worker from the pinned backend image; disabled the prior worker.
- Authenticated API reported worker online and the prior theme still active.
- Produced a real theme-package.zip from the existing published independent theme with the new CLI.
- Built and published the separate design starter in run 46584632571. Its development layouts
  are local while catalog/profile data come from the real API; production keeps published content.
- One default main validation run was inadvertently triggered by a multi-commit push and had
  ended before the cancellation workflow arrived. Its result is not used as release validation.
  Subsequent pushes and tag workflows separated build/publication from application tests.
- No separate manual, browser, checkout or different-theme activation/rollback exercise was run.
  The evidence above covers real builds, publication, migration and current installation state.
