# اجرای پایلوت مستقل

Docker Engine، Docker Compose v2، Bash و OpenSSL لازم هستند. پورت‌ها به `127.0.0.1` محدودند. پرداخت mock است و پیامک واقعی ارسال نمی‌شود. مدیر و داده نمونه فقط با `APP_ENV=test` در دیتابیس تازه ساخته می‌شوند.

```bash
cd /home/amanc/app/dyson/commerce-platform
./pilot init
./pilot up
./pilot status
```

فروشگاه `http://localhost:3021` و پنل `http://localhost:3020/admin-login` است. نام کاربری `pilot-admin` است. رمز تصادفی در مقدار `PILOT_ADMIN_PASSWORD` فایل `.env.pilot` قرار دارد. این فایل وارد Git نمی‌شود. ساخت اولیه چند دقیقه طول می‌کشد؛ `./pilot logs` وضعیت را نشان می‌دهد.

## بررسی ویرایشگر

1. در `/admin/builder` قالب خانه، محصول یا دسته را انتخاب کنید یا قالب صفحه اختصاصی بسازید.
2. پیش‌نمایش را باز کنید و روی بخش موردنظر کلیک کنید.
3. متن، تصویر، منبع اطلاعات یا ترتیب را تغییر دهید و پیش‌نویس را ذخیره کنید.
4. نتیجه را در موبایل و دسکتاپ بررسی کنید.
5. انتشار را تأیید کنید. صفحه اختصاصی در `/pages/شناسه-قالب` در دسترس است.
6. نسخه قدیمی را از فهرست انتشارها به پیش‌نویس بازگردانید و پس از بررسی دوباره منتشر کنید.

`./pilot down` داده‌های volume را حذف نمی‌کند. اجرای بعدی `./pilot up` اطلاعات را نگه می‌دارد. seed تکراری داده اضافه نمی‌کند و روی دیتابیس دارای اطلاعات ناشناخته اجرا نمی‌شود.

## فروشگاه دوم

```bash
PILOT_ENV_FILE=.env.pilot.home ./pilot init
```

در فایل جدید این مقدارها را تغییر دهید و کلیدهای تصادفی مستقل را نگه دارید.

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

نام پروژه متفاوت شبکه و volumeهای مجزا ایجاد می‌کند. پایلوت اول پوشاک دارای تنوع سایز و پایلوت دوم لوازم خانه با ویژگی‌های متفاوت است. تغییر صنف روی دیتابیس seedشده مجاز نیست؛ برای نمونه تازه نام پروژه مستقل بسازید.

## بررسی‌های توسعه

Node.js 24، ابزار Go مطابق `backend/go.mod` و Python 3 لازم است.

```bash
npm ci
npm run typecheck:storefront
npm run build:storefront
cd admin
npm ci
npm test
npm run build
```

برای بک‌اند، `DATABASE_URL` را به PostgreSQL آزمایشی با دسترسی ساخت دیتابیس تنظیم کنید و از ریشه اجرا کنید.

```bash
python3 scripts/test-backend.py
```

این دستور نصب تازه، اجرای دوباره مهاجرت‌ها، ارتقا از مهاجرت ۳۵ با حفظ قیمت و موجودی، و تست هر بسته در دیتابیس مستقل را بررسی و دیتابیس‌های موقت خودش را پاک می‌کند. برای PostgreSQL داخل Docker، `COMMERCE_TEST_POSTGRES_CONTAINER` و در صورت نیاز `COMMERCE_TEST_DATABASE_USER` قابل تنظیم‌اند. اتصال سرور واقعی یا پایلوت به‌صورت پیش‌فرض انتخاب نمی‌شود.

تست واقعی ویرایشگر در `admin/e2e/platform-pilot.spec.ts` و تست جداسازی در `platform-isolation.spec.ts` است. `E2E_BASE_URL`، `PILOT_STOREFRONT_URL` و `PILOT_ADMIN_PASSWORD` را مطابق پایلوت تنظیم کنید. تست جداسازی به `PILOT_SECOND_STOREFRONT_URL` نیاز دارد. این تست‌ها محتوای آزمایشی می‌سازند و باید روی پایلوت اجرا شوند.

انتشار GitHub/GHCR، دامنه، TLS و پرداخت واقعی جزو اجرای محلی نیستند. راهنمای نصب نسخه منتشرشده در README است؛ پیش از آن باید نسخه هسته و سه تصویر backend/admin/storefront منتشر و قفل شوند.

## قالب بیرونی

برای ساخت مخزن Next.js مشتری، `./new-next-storefront ../client-storefront` را اجرا و [راهنمای قالب بیرونی](external-next-template.md) را دنبال کنید. این پروژه هسته و ادمین را کپی نمی‌کند و بسته‌های SDK را در vendor خودش دارد. پس از اجرا و ثبت شناسنامه، پیش‌نمایش پنل باید با `ADMIN_STOREFRONT_URL` به همان برنامه Next.js متصل شود.

مرکز سئو در `/admin/seo` و قواعد اختصاص قالب محصول به دسته در تنظیمات قالب محصول در ویرایشگر قرار دارند. انتشار تغییر کد قالب به build نیاز دارد؛ ویرایش محتوای بخش‌ها از پنل انجام می‌شود.
