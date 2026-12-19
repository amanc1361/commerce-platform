# تحویل قالب به توسعه‌دهنده با یک پرامپت

بستهٔ آماده در [delivery/project-handoff.zip](../delivery/project-handoff.zip) و پوشهٔ بازشدهٔ [project-handoff](../delivery/project-handoff/START.fa.md) قرار دارد. قالب شخصی مالک هنوز اضافه نشده است.

مالک ZIP یا پوشهٔ HTML/CSS/JS/images را در input/ می‌گذارد و خواسته‌های خود را در requirements.md می‌نویسد. توسعه‌دهنده پوشه را در ابزار کدنویسی باز و متن کامل PROMPT.fa.md را ارائه می‌کند. مسیرها از همین پوشه کشف می‌شوند؛ فرم مرحله و PROJECT-BRIEF لازم نیست.

پرامپت کامل، ده بخش توافق قبلی دربارهٔ Next.js 16.5، SSR، اتصال متمرکز، cache، متن و توکن‌های طراحی، حفظ طرح، رفتارهای مستقل، کیفیت و تحویل را حفظ کرده و خواندن قالب HTML/CSS/JS و تصاویر، اتصال لوکال، ثبت محتوای پنل و استقرار همان سورس را افزوده است. کد ادمین/بک‌اند تغییر نمی‌کند؛ مدیریت محتوا با قرارداد عمومی قالب و API موجود انجام می‌شود و موارد فراتر از توان قرارداد باید گزارش شوند.

مرجع قابل ویرایش پرامپت: [scripts/developer-handoff/PROMPT.fa.md](../scripts/developer-handoff/PROMPT.fa.md). برای تهیهٔ مجدد تحویل، [package.py](../scripts/developer-handoff/package.py) فقط آرشیوهای آماده و مستندات را بسته‌بندی می‌کند؛ application tool، npm، Docker، تست یا build اجرا نمی‌کند. خروجی موجود را بازنویسی نمی‌کند؛ برای خروجی دیگر مسیر تازه بدهید:

```bash
python3 scripts/developer-handoff/package.py --output /tmp/commerce-handoff-next
```

کیت پایه از commerce-designer-kit-v26.zip است؛ package.json بازهٔ ^16.4.6 و lockfile نسخهٔ دقیق Next 16.5.1 دارد. تغییرات داخل کیتِ تحویل فقط مستندات‌اند و فایل‌های اجرایی/vendor/lockfile حفظ شده‌اند. محیط backend-admin از **آرشیو** local-latest.zip کپی شده، نه از پوشهٔ لوکالِ قابل تغییر آن. مشخصات و اثر انگشت‌ها در PACKAGE-INFO.json و SHA256SUMS ثبت شده‌اند. این بسته حامل اطلاعات ورود توسعهٔ محلی است و عمومی نمی‌شود.

وجود imageهای ارجاع‌شده در آرشیو Docker بررسی شده است؛ این بررسی فایل‌ها تأیید runtime یا گردش پنل و خرید نیست. تست، build، نصب، راه‌اندازی یا دیپلوی در تهیهٔ تحویل اجرا نشده‌اند و تغییرات تازهٔ سورس هسته خودکار وارد imageهای قبلی نشده‌اند.
