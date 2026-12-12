# ساخت بسته برای مالک مخزن

فرانت‌کار فقط ZIP خروجی را می‌گیرد. روی Linux amd64، Docker، Go مطابق go.mod، Node سازگار با پروژه، npm و Python 3 با PyYAML لازم‌اند.

```sh
./scripts/frontend-devbox/build
```

خروجی delivery/frontend-devbox.zip است. ایمیج‌ها از کد فعلی ساخته می‌شوند؛ manifest.json revision، تغییرات محلی و شناسه ایمیج‌ها را ثبت می‌کند. خروجی delivery در git نادیده گرفته می‌شود. هیچ دیتابیس، volume یا dump داده به بسته اضافه نمی‌شود.

این نسخه pilot-seed را ندارد. devbox-init فقط روی یک دیتابیس تازهٔ محلی اجرا می‌شود، پیش‌فرض‌های محتوایی/ارسال migration را حذف می‌کند و تنها مدیر devbox-admin را می‌سازد. دیتابیس غیرخالی را پاک یا بازنویسی نمی‌کند. نام Compose commerce-frontend-devbox-empty است تا داده نسخه‌های نمونه دوباره استفاده نشود. پرداخت پیش‌فرض disabled است.

برای بررسی خالی‌بودن و ورود مدیر، بدون ساخت محصول یا مشتری:

```sh
cd delivery/frontend-devbox
docker load -i images.tar.gz
docker compose up -d --wait --wait-timeout 240
cd ../..
python3 scripts/frontend-devbox/verify.py delivery/frontend-devbox
```

تست جریان محصول/گالری باید روی پروژه Compose مستقل و قابل حذف انجام شود؛ اطلاعات تست و تصاویر آن نباید به پوشه تحویل یا دیتابیس خالی تحویل افزوده شوند. قراردادها بدون نمونهٔ پاسخ ثبت‌شده منتشر می‌شوند و فایل‌های آزمون UI داخل ZIP قرار نمی‌گیرند.

نسخه Swagger UI پین شده است و UI و مجوزهای آن داخل بسته‌اند. فایل .env و credentials.txt محلی خروجی را وارد git نکنید. ساخت ایمیج به‌تنهایی اثبات سلامت runtime نیست؛ تست‌های انجام‌شده باید جداگانه ثبت شوند.
