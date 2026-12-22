# تحویل خام ادمین، بک‌اند و فرانت

بستهٔ جاری: [commerce-raw-starter-2026-12-22-final.zip](../delivery/commerce-raw-starter-2026-12-22-final.zip).
راهنمای بازشده: [START.fa.md](../delivery/commerce-raw-starter-2026-12-22-final/START.fa.md).
پرامپت مخصوص همین خروجی: [PROMPT.fa.md](../delivery/commerce-raw-starter-2026-12-22-final/PROMPT.fa.md).

فرانت فقط اسکلت Next.js با صفحهٔ خالی، اتصال سروری API، proxy، health و manifest پایه است؛ CSS، قالب، تصویر، فونت، هدر، فوتر و UI فروشگاهی ندارد. قالب آینده در input/ قرار می‌گیرد. ادمین/بک‌اند سورس کامل موجود را دارند؛ ساخت ویرایشگر اختصاصی مطابق قالب آینده هنوز انجام نشده است.

سورس core از /home/amanc/app/banizhestore/core گرفته شده تا با فایل‌های دیپلوی معرفی‌شده هم‌نسخه باشد. هیچ دیتابیس، رمز، env خصوصی، محصول، سفارش یا مشتری محلی وارد بسته نشده است. dependency metadata فرانت از lockfile موجود گرفته و offline با lifecycle script غیرفعال مرتب شده است؛ ارتقای وابستگی انجام نشده است.

کپی قابل ویرایش ابزارهای دیپلوی در [scripts/deployment-kit](../scripts/deployment-kit/) است. گزارش اصلاحات و محدودیت‌ها در [REVIEW.fa.md](../scripts/deployment-kit/REVIEW.fa.md) و fingerprint فایل‌های اصلی در UPSTREAM.json است. نسخه‌های اصلی مالک دست‌نخورده‌اند. مسیر اصلی انتشار image با deployment/deploy.sh است؛ روی سرور خالی/مشترک دارای Ubuntu 24.04+ AMD64 و پراکسی میزبان Nginx یا Caddy. این مرحله هیچ اتصال SSH یا نصب سرور انجام نداده است.

۱۲ آزمون fixture/mock ابزارهای دیپلوی و syntax پایتون/بش پاس شده‌اند. CRC و checksum همهٔ فایل‌های ZIP بررسی شده‌اند. build/typecheck فرانت و ادمین، تست بک‌اند، migration و دیپلوی اجرا نشده‌اند؛ تأیید runtime یا production انجام نشده است.

برای تهیهٔ خروجی جدید در مسیر تازه:

```bash
python3 scripts/developer-handoff/package-raw.py \
  --core-source /home/amanc/app/banizhestore/core \
  --output /tmp/commerce-raw-starter-new
```

بسته‌ساز سورس هسته، فایل‌های deployment-kit و metadata کیت موجود در delivery/project-handoff/frontend-kit.zip را لازم دارد. خروجی قبلی را بازنویسی نمی‌کند.
