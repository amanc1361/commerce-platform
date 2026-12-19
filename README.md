# هستهٔ مشترک فروشگاه

برای دریافت سورس بک‌اند، پنل و فرانت اختصاصی از مخزن‌های GitHub خودتان و نصب بدون قالب پیش‌فرض، [راهنمای نصب مستقیم از GitHub](docs/install-from-github.md) را ببینید.

برای چند فروشگاه روی یک سرور با PostgreSQL و Redis موجود، از [راهنمای زیرساخت مشترک](docs/shared-server.md) استفاده کنید؛ این حالت نصب جداگانه دارد و سرویس‌های قبلی را جایگزین نمی‌کند.

برای طراحی بیرون از هسته و اتصال قالب، از [راهنمای سه‌مرحله‌ای قالب مستقل](docs/connect-a-theme.md) شروع کنید.

برای انتقال HTML/CSS/JavaScript روی **کیت موجود**، [مسیر ادامه از لوکال تا سرور](docs/html-theme-local-to-server.fa.md) شامل پرامپت واحد و به‌روزرسانی راهنماهای همان پروژه است؛ ساخت فرانت یا پنل دیگری لازم نیست.

برای تحویل ساده به توسعه‌دهنده، [پوشهٔ آمادهٔ تحویل](docs/developer-handoff.fa.md) شامل کیت پایه، محیط بک‌اند/ادمین، محل ZIP قالب و یک پرامپت کامل است؛ مدیریت مرحله و brief توسط مالک لازم نیست.

نسخهٔ هسته `v1.1.1` شامل SDK `0.2.0` و ایمپورت قالب منتشر شده و نصب محلی به آن ارتقا یافته است. [راهنمای ساده اتصال قالب](docs/connect-a-theme.md) و [راه‌اندازی worker](docs/theme-package.md).

**نسخه فعلی `v1.1.1`:** هر سه ایمیج بک‌اند، پنل و فروشگاه عمومی‌اند و نصب‌کننده، worker ایمپورت را نیز روی میزبان systemd آماده می‌کند. [جزئیات انتشار و وضعیت بررسی‌ها](docs/releases/v1.1.1.md).

برای راه‌اندازی سایت و پنل روی سرور مشتری با یک فرمان، از [نصب‌کننده تعاملی](docs/one-command-install.md) استفاده کنید:

```bash
curl -fsSL https://raw.githubusercontent.com/amanc1361/commerce-platform/installer-v1.1.1.1/install -o commerce-install.sh && sudo bash commerce-install.sh
```

در ساختار جدید، فروشگاه و پنل روی یک دامنه‌اند: `https://example.com` و `https://example.com/admin`. فقط DNS همان دامنه را به سرور متصل کنید. فرمان نصب، سرویس‌ها، HTTPS، مدیر اولیه و صفحات پیش‌فرض را آماده می‌کند؛ اطلاعات کالا و کلیدهای درگاه/پیامک متعلق به مشتری‌اند.

برای رایانه محلی، همان فرمان را با `--local` اجرا کنید؛ DNS یا SSL لازم نیست و سایت و پنل روی `http://localhost:8088` و `/admin` قرار می‌گیرند. حالت محلی فقط روی loopback منتشر می‌شود و از همان ایمیج‌های آماده استفاده می‌کند. جزئیات ادامه نصب نیمه‌تمام در [راهنمای نصب](docs/one-command-install.md#اجرای-محلی-بدون-dns-و-ssl) آمده است.

موتور Next.js سمت سرور، بسته‌های قالب مستقل و ویرایشگر `/admin/theme-content` به این مخزن اضافه شده‌اند. برای شروع از [راهنمای پایلوت](docs/pilot.md) استفاده کنید. [معماری](docs/architecture.md) مرز هسته و قالب و محدودیت‌های نسخه اول را توضیح می‌دهد. استخراج تا مهاجرت ۴۷ به‌روز شده است؛ مهاجرت ۴۸ انتشار قالب و مهاجرت ۴۹ شناسنامه قالب بیرونی، اختصاص گروهی و نسخه کش را اضافه می‌کند؛ مهاجرت ۵۰ کش روابط کالاهای مکمل را تازه می‌کند.

```bash
./pilot init
./pilot up
```

موتور عمومی در `storefront-runtime/`، قرارداد TypeScript در `packages/storefront-contract/` و قالب‌ها در `themes/` هستند. [اتصال قالب Next.js بیرونی](docs/external-next-template.md) با SDK و مخزن مستقل پشتیبانی می‌شود. مرکز سئو در `/admin/seo` است. قرارداد سند صفحه [JSON Schema](contracts/storefront.schema.json) و مسیرهای جدید [OpenAPI](contracts/storefront.openapi.json) دارند.

کد مرجع API و مهاجرت‌های PostgreSQL در `backend/`، پنل مستقل در `admin/` و قرارداد API در `contracts/openapi.yaml` است. قابلیت‌های مشتری، سبد، خرید دوباره، کیف پول، موجودی وزنی و رهگیری کالا همراه هسته منتقل شده‌اند. تاریخچهٔ فایل‌های انتخاب‌شده از دو مخزن دایسون و تغییرات محلی زمان استخراج در Git ثبت شده است.

هر فروشگاه مخزن، سرور، پایگاه داده، رسانه، کلیدها و دامنه‌های خودش را دارد. هسته و پنل با یک شمارهٔ نسخه منتشر می‌شوند. مخزن هر فروشگاه نسخهٔ دقیق هر دو ایمیج و ایمیج قالب خودش را در `store.lock.env` نگه می‌دارد. تغییر نسخهٔ یک فروشگاه روی بقیه اثری ندارد.

## ۱. یک‌بار روی رایانهٔ توسعه

دستورها برای Bash هستند. Git، GitHub CLI و Docker با Buildx و Compose v2 لازم است. انتشار فعلی برای سرور لینوکسی AMD64 است. با حساب GitHub دارای دسترسی ایجاد مخزن و پکیج وارد شوید. نام مالک را به حروف کوچک وارد کنید. برای سازمان، سیاست سازمان باید به GitHub Actions اجازهٔ نوشتن Packages بدهد.

```bash
cd /home/amanc/app/dyson/commerce-platform
gh auth login
read -rp 'GitHub owner: ' OWNER
CORE="$OWNER/commerce-platform"
git remote add origin "git@github.com:$CORE.git" # فقط اگر remote هنوز تنظیم نشده است
git push -u origin main
git tag v1.0.1
git push origin v1.0.1
gh run list --repo "$CORE" --branch v1.0.1
```

صبر کنید اجرای مربوط به تگ در Actions سبز شود. این اجرا تست‌ها را انجام می‌دهد و ایمیج‌های `commerce-platform-backend` و `commerce-platform-admin` را در GHCR منتشر می‌کند. هر تگ را فقط یک‌بار استفاده کنید.

## ۲. انتخاب قالب

قالب یک سرویس HTTP مستقل روی پورت ۳۰۰۰ است. مرورگر API را از `/api/v1` همان دامنه می‌خواند. آدرس سمت سرور `INTERNAL_API_URL=http://backend:8080/api/v1` است. شناسنامه، منو، پالت و تسویه‌حساب در [قرارداد قالب](backend/docs/reusable-storefront.md) توضیح داده شده‌اند. ایمیج `commerce-platform-storefront` موتور و قالب‌های مرجع این مخزن را دارد؛ می‌توانید همین موتور با بسته قالب اختصاصی یا یک فرانت سازگار دیگر را انتخاب کنید. اگر ایمیج خصوصی آماده دارید، به مرحلهٔ ۳ بروید.

برای انتشار قالب از سورس خودتان، از ریشهٔ checkout مشخصِ فرانت دارای Dockerfile اجرا کنید. نام پکیج جدیدی برای قالب انتخاب کنید. اعتبار رجیستری باید مجوز نوشتن پکیج داشته باشد. قبل از ساخت، تمام تغییرات موردنیاز قالب را در مخزن خودش ثبت کنید.

```bash
docker login ghcr.io
read -rp 'Storefront image including version (ghcr.io/owner/name:v1.0.1): ' FRONT
test -z "$(git status --porcelain)" && docker buildx build --platform linux/amd64 -t "$FRONT" --push .
```

## ۳. ایجاد مخزن مستقل هر فروشگاه روی رایانهٔ توسعه

از ریشهٔ مخزن هسته اجرا کنید. اولین دستور چهار مقدار اختصاصی فروشگاه را می‌گیرد. مسیر مقصد باید جدید باشد. برای پکیج‌های خصوصی، حساب رجیستری رایانهٔ توسعه به دسترسی خواندن هر سه پکیج نیاز دارد.

```bash
read -rp 'Shop repo name: ' SHOP; read -rp 'Shop domain: ' DOMAIN; read -rp 'Admin domain: ' ADMIN; read -rp 'ACME email: ' EMAIL
read -rp 'Storefront image including version: ' FRONT
./new-store "../$SHOP" "$DOMAIN" "$ADMIN" "$EMAIL"
cd "../$SHOP"
docker login ghcr.io
./store pin "ghcr.io/$OWNER/commerce-platform" v1.0.1 "$FRONT"
git add .
git commit -m 'Configure independent store'
gh repo create "$OWNER/$SHOP" --private --source=. --remote=origin --push
```

## ۴. نصب روی سرور فروشگاه

دامنه و زیردامنهٔ مدیریت را با رکورد A به IP سرور متصل کنید. اگر AAAA دارید، IPv6 نیز باید به همین سرور برسد. پورت‌های TCP ۸۰ و ۴۴۳ باید از اینترنت به Caddy برسند و آزاد باشند. این دستورها برای سرور اختصاصی فروشگاه با Docker Engine، Compose v2، Git، Bash، curl، openssl و flock هستند. کاربر باید مجوز اجرای Docker و clone مخزن خصوصی را داشته باشد. روی Ubuntu 24.04 تازه، برای آماده کردن ابزارها می‌توانید دستورهای زیر را با کاربر دارای sudo اجرا کنید. اگر میزبان از قبل Docker دارد، از همان نصب استفاده کنید. پس از تغییر گروه، یک بار از حساب خارج شوید و دوباره وارد شوید.

```bash
sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2 git curl openssl util-linux
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
```

در `docker login` برای GHCR از نام کاربری و توکن دارای `read:packages` با دسترسی به هر سه پکیج استفاده کنید.

```bash
read -rp 'GitHub owner: ' OWNER; read -rp 'Shop repo name: ' SHOP
git clone "git@github.com:$OWNER/$SHOP.git"
cd "$SHOP"
docker login ghcr.io
./store init
./store sms
./store install
./store check
```

`sms` کلید و نام قالب تأیید کاوه‌نگار را تعاملی می‌گیرد. این دو مقدار متعلق به همان فروشگاه‌اند. Caddy صدور و تمدید گواهی هر دو دامنه را انجام می‌دهد. نصب وقتی موفق است که صفحات فروشگاه و ورود پنل و API هر دو دامنه از طریق HTTPS پاسخ دهند. مالک یک بار در `https://ADMIN_DOMAIN/admin-login` با پیامک وارد شود. سپس روی سرور اجرا کنید و دوباره وارد پنل شوید.

```bash
read -rp 'Verified owner mobile: ' MOBILE
./store admin "$MOBILE"
```

نام و لوگو، مشخصات فروشگاه، درگاه پرداخت و شیوه‌های ارسال را در پنل همان فروشگاه وارد کنید. پرداخت در نصب تازه غیرفعال است. سپس در «محتوای قالب» قالب‌های پیش‌فرض خانه، محصول و دسته را بررسی و منتشر کنید. نصب تازه تا پیش از این مرحله صفحه اصلی منتشرشده ندارد؛ بررسی نصب، صفحه عمومی `/shop` و ورود پنل و API را کنترل می‌کند.

## ۵. انتشار تغییر و ارتقای انتخابی

اصلاح مشترک را یک‌بار در مخزن هسته ثبت و به main ارسال کنید، سپس نسخهٔ جدید بدهید. پس از سبز شدن اجرای تگ، روی رایانهٔ توسعه در مخزن هر فروشگاهی که باید ارتقا پیدا کند دستورهای زیر را اجرا کنید. برای حفظ قالب فعلی، ایمیج قفل‌شده از فایل خوانده می‌شود.

```bash
# در مخزن هسته پس از ثبت تغییرها
git push origin main
git tag v1.0.1
git push origin v1.0.1

# در مخزن فروشگاه
FRONT=$(sed -n 's/^STOREFRONT_IMAGE=//p' store.lock.env)
./store pin "ghcr.io/$OWNER/commerce-platform" v1.0.1 "$FRONT"
git add store.lock.env
git commit -m 'Upgrade commerce platform to v1.0.1'
git push

# روی سرور، در همان پوشهٔ نصب قبلی
git pull --ff-only && ./store upgrade
```

برای تغییر قالب، در دستور pin ایمیج قالب جدید را وارد کنید. برای دریافت تغییرهای اسکریپت نصب، Compose و Caddy از checkout نسخهٔ موردنظر هسته `./sync-store ../SHOP_REPO` را اجرا کنید و تغییرات ایجادشده را در مخزن فروشگاه بازبینی و ثبت کنید. اگر فایل‌های قالب استقرار را دستی تغییر داده باشید، همگام‌سازی متوقف می‌شود تا آن تغییرات را ادغام کنید.

## پشتیبان‌گیری و برگشت

برای snapshot هماهنگ دیتابیس، رسانه و کلیدها، بررسی بازیابی و خروجی رمزگذاری‌شده، [راهنمای بکاپ کامل](docs/full-backup.fa.md) را ببینید.

`./store backup` از دیتابیس فعال فایل PostgreSQL custom dump در `backups/` می‌گیرد و فهرست آن را با pg_restore بررسی می‌کند. نصب قبل از اجرای مهاجرت‌ها همین پشتیبان را می‌گیرد. فایل‌های خصوصی `.env.db` و `.env.backend`، پوشهٔ `.store/` و volumeهای رسانه، فایل‌های ورودی و Caddy را نیز در پشتیبان سرور نگه دارید. کلید رمزگذاری تنظیمات برای بازیابی اطلاعات اتصال سرویس‌ها لازم است.

`./store rollback` ایمیج‌های نصب موفق قبلی را فعال می‌کند. بعد از بازگشت، فایل قفل متناظر را در مخزن فروشگاه نیز ثبت کنید. مهاجرت‌ها رو به جلو هستند. پیش از انتشار تغییری که با نسخهٔ قبلی سازگار نیست باید بازگردانی دیتابیس و رسانه از نسخهٔ پشتیبان هماهنگ را در نصب آزمایشی تمرین کنید. برای فروشگاه موجودی که داده دارد ابتدا روی کپی دیتابیس و رسانهٔ همان فروشگاه ارتقا را بررسی کنید. هر بار از همان پوشه و همان نام پروژهٔ Compose استفاده کنید.

## کیت آماده طراح

برای تحویل پروژه مستقل به طراح ناآشنا، `./build-designer-kit delivery/commerce-designer-kit.zip` را اجرا کنید. ZIP شامل lockfile، SDK، راهنمای کوتاه فارسی، پرامپت طراحی و دستورهای راه‌اندازی و تحویل است. [راهنمای مسئول سیستم و طراح](docs/designer-kit.md).
