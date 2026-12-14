# نصب مستقیم از GitHub بدون قالب پیش‌فرض

این مسیر برای سرور مستقل تازه است: سورس بک‌اند و پنل از یک مخزن، فرانت اختصاصی از مخزن دیگر دریافت و روی سرور build می‌شوند. هیچ ایمیج فروشگاه مرجع build یا اجرا نمی‌شود. آدرس هر دو مخزن را مالک وارد می‌کند. مسیر قدیمی نصب با ایمیج‌های منتشرشده همچنان جداست.

## فرمان اصلی

روی سرور Ubuntu AMD64 با Git و curl آماده، ابتدا نسخه هسته‌ای را بگیرید که تغییرات `--from-git` در آن منتشر شده باشد:

```bash
git clone https://github.com/YOUR_USER/YOUR_CORE.git commerce-platform
cd commerce-platform
sudo bash ./install --from-git --install-docker
```

نصب‌کننده دامنه، ایمیل SSL، نام فروشگاه، آدرس GitHub بک‌اند/پنل و آدرس GitHub فرانت را می‌پرسد. نام branch پیش‌فرض برای هر دو `main` است. حالت با تمام ورودی‌های صریح:

```bash
sudo bash ./install --from-git --install-docker --non-interactive \
  --core-repo https://github.com/YOUR_USER/YOUR_CORE.git \
  --core-ref main \
  --frontend-repo https://github.com/YOUR_USER/YOUR_FRONT.git \
  --frontend-ref main \
  --shop shop.example.com \
  --email owner@example.com \
  --name 'نام فروشگاه'
```

برای مشاهده برنامه بدون تغییر فایل یا سرویس، `--plan` اضافه کنید. tag یا commit مشخص برای نصب قابل تکرار ترجیح دارد. پارامتر `--release` نسخه سورس را انتخاب نمی‌کند؛ سورس با `--core-ref` و `--frontend-ref` انتخاب می‌شود.

## الزامات کوتاه

- رکورد A/AAAA دامنه به همین سرور برسد و پورت‌های ۸۰ و ۴۴۳ آزاد باشند. Caddy گواهی HTTPS را صادر و تمدید می‌کند. اگر این پورت‌ها اشغال باشند هیچ سرویس موجودی متوقف نمی‌شود.
- مخزن هسته باید `backend/Dockerfile`، `admin/Dockerfile` و ابزارهای همین نسخه نصب را داشته باشد. مخزن فرانت باید Dockerfile production در ریشه داشته و روی `0.0.0.0:3000` پاسخ دهد. این مسیر برای فرانت استاتیک بدون وب‌سرور یا Dockerfile طراحی نشده است.
- فرانت باید `/api/commerce/manifest` و مسیرهای فروشگاهی موردنیاز قرارداد را داشته باشد. اگر شناسنامه در دسترس نباشد، نصب اولیه با خطا متوقف می‌شود؛ هیچ قالب مرجعی جایگزین نمی‌شود. بخش‌های اسناد اولیه باید در registry فرانت پشتیبانی شوند؛ ناسازگاری گزارش می‌شود و به قالب مرجع تبدیل نمی‌شود.
- API سمت سرور `http://backend:8080/api/v1`، API مرورگر `/api/v1` و نشانی عمومی همان دامنه است. نصب‌کننده این مقادیر را برای build و اجرا می‌دهد؛ Dockerfile فرانت باید ARGهای موردنیاز خود از جمله `NEXT_PUBLIC_API_URL` و `NEXT_PUBLIC_SITE_URL` را مصرف کند. تنظیمات private فقط در بک‌اند می‌مانند.
- ابزارها و در صورت اجازه Docker آماده می‌شوند؛ سرور به نصب مستقیم Go یا Node نیاز ندارد، اما برای build به اینترنت و دسترسی رجیستری ایمیج‌های پایه و وابستگی‌ها نیاز دارد. سورس‌های دارای submodule/LFS باید پیش از استفاده با این مسیر سازگار شوند.
- برای مخزن خصوصی، دسترسی Git باید برای حساب اجراکننده نصب آماده باشد. توکن را داخل URL یا فرمان ننویسید. SSH از نوع `git@github.com:USER/REPO.git` پشتیبانی می‌شود؛ host key را قبلاً تأیید و credential/SSH agent حساب اجرایی را آماده کنید. دریافت unattended با HTTPS به credential helper همان حساب نیاز دارد.

## نتیجه نصب و ادامه پس از خطا

commit واقعی هر دو مخزن در `.store/git-source.json` ثبت می‌شود و ایمیج‌های buildشده با شناسه immutable محلی `sha256:...` در `store.lock.env` قفل می‌شوند. سرویس backend/admin/storefront برای این شناسه‌ها pull نمی‌زند؛ PostgreSQL، Redis و Caddy از رجیستری دریافت می‌شوند. قبل از موفقیت هر سه build، قفل ایمیج جدید نوشته نمی‌شود. عملیات پس از آن شامل پشتیبان‌گیری، migration، اجرای سرویس‌ها، ساخت مدیر اولیه، ثبت فرانت اختصاصی، تنظیم HTTPS و بررسی سلامت است. ساخت سورس موفق به‌تنهایی تضمین اتصال واقعی خرید نیست.

در قطع نصب، همان دستور با همان مخزن‌ها و refها را تکرار کنید؛ commit ثبت‌شده دوباره استفاده می‌شود، تنظیمات و داده‌ها حفظ می‌شوند. تکرار نصب تکمیل‌شده فقط check انجام می‌دهد و branch جدید را خودکار deploy نمی‌کند. اگر نصب در مرحله ناسازگاری فرانت متوقف شد، با روش مسئول استقرار آن را اصلاح کنید؛ تغییر ref نصب نیمه‌تمام خودکار پذیرفته نمی‌شود.

```bash
sudo /opt/commerce/shop.example.com/store check
sudo /opt/commerce/shop.example.com/store backup
```

نشانی فروشگاه `https://shop.example.com` و ورود مدیر `https://shop.example.com/admin-login` است. نام کاربری پیش‌فرض `owner-admin` و فرمان نمایش رمز در پایان نصب ارائه می‌شود. کلید پیامک و درگاه و تنظیم ارسال از پنل تکمیل می‌شوند. برای نگه‌داری امکان rollback، ایمیج‌های محلی نسخه قبلی را حذف نکنید؛ dump دیتابیس، رسانه و کلیدهای خصوصی را خارج از سرور نگه دارید.

این قابلیت محلی پیاده‌سازی شده؛ تا زمان انتشار تغییرات در مخزن خودتان، نسخه عمومی قبلی گزینه `--from-git` را ندارد. آزمایش‌های انجام‌شده مربوط به checkout/build شبیه‌سازی‌شده، API محلی و Compose هستند؛ نصب روی سرور مشتری و صدور SSL واقعی در این تغییر اجرا نشده است.

## خطای RUN --mount و BuildKit

پیغام `the --mount option requires BuildKit` یعنی builder قدیمی استفاده شده؛ این پیام نشانه مسدودبودن Docker Hub نیست. مسیر جدید صریحاً `docker buildx build --load` اجرا می‌کند و پیش از build وجود Buildx را بررسی می‌کند. خروجی به Docker محلی وارد و شناسه واقعی ایمیج از `docker image inspect` خوانده می‌شود تا Compose بتواند همان ایمیج را اجرا کند.

```bash
sudo docker buildx version
```

اگر Buildx موجود نیست، افزونه مطابق نصب فعلی Docker لازم است: بسته `docker-buildx-plugin` برای مخزن رسمی Docker CE یا `docker-buildx` برای Docker مخزن Ubuntu. نصب Docker موجود را با روش دیگری جایگزین نکنید. برای ادامه با نصب‌کننده قدیمی مبتنی بر `docker build`، در صورت آماده بودن Buildx/BuildKit همان فرمان قبلی را با `sudo env DOCKER_BUILDKIT=1 GIT_SSH_COMMAND='ssh -i /root/.ssh/commerce_frontend -o IdentitiesOnly=yes' bash ./install ...` اجرا کنید. خطای واقعی دریافت ایمیج از رجیستری باید جداگانه بررسی شود؛ این اصلاح تنظیمات registry mirror یا daemon میزبان را تغییر نمی‌دهد.

## خطای permission denied روی migration در نصب اولیه

علت شناخته‌شده نسخه اولیه نصب از سورس، دریافت فایل‌های Git تحت umask خصوصی `077` بود؛ فایل SQL با مجوز `600` و پوشه با مجوز `700` داخل ایمیج برای کاربر `app` قابل خواندن نبودند. اصلاح، umask دریافت فایل‌های tracked را به `022` محدود می‌کند؛ فایل‌های رمز و متادیتا همچنان با `077` ساخته می‌شوند. Dockerfile جدید بک‌اند نیز مجوز پوشه‌های migration را `755` و فایل‌ها را `644` می‌کند.

اگر نصب نخست پیش از فعال‌شدن سرویس‌ها در همین مرحله شکست خورده، ابزار `scripts/repair-source-permissions.py` را به سرور منتقل و از پوشه checkout هسته اجرا کنید:

```bash
sudo python3 /path/to/repair-source-permissions.py /opt/commerce/shop.example.com
```

ابزار فقط helper محلی checkout را اصلاح می‌کند و قفل ایمیج‌های نصب ناموفق را با نام زمان‌دار داخل `.store` نگه می‌دارد تا اجرای مجدد نصب، تصاویر را از همان commitهای قبلی با مجوز صحیح بازسازی کند. دستور اصلی نصب را با همان کلید SSH و همان مخزن‌ها، refها و دامنه تکرار کنید. دیتابیس، Redis، volumeها و کلیدها حذف یا عوض نمی‌شوند. ابزار برای نصب دارای `.store/active` یا نصب تکمیل‌شده اجرا نمی‌شود؛ تعمیر نصب فعال نیازمند برنامه ارتقای جداست.

## فرانت با متغیر COMMERCE_API_ORIGIN

بعضی فرانت‌های مستقل (از جمله نسخه بررسی‌شده آجیل مولودی) مسیر `/api/v1` را در کد به origin اضافه می‌کنند و به‌جای `INTERNAL_API_URL` از `COMMERCE_API_ORIGIN` می‌خوانند. سرویس storefront در هر دو Compose مستقل و مشترک اکنون هر دو قرارداد را دریافت می‌کند:

```text
INTERNAL_API_URL=http://backend:8080/api/v1
COMMERCE_API_ORIGIN=http://backend:8080
```

برای فرانت دوم نباید `/api/v1` را دوباره داخل COMMERCE_API_ORIGIN قرار داد. خطای `ECONNREFUSED 127.0.0.1:18880` با origin پیش‌فرض محیط توسعه، با اصلاح همین متغیر زمان اجرا و recreate فقط storefront بررسی می‌شود؛ وجود خطاهای مستقل در route یا manifest هنوز نیازمند بررسی جداگانه است.
