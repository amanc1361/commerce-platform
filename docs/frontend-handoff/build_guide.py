from pathlib import Path
import base64, html, json

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'delivery/frontend-handoff'
meta=json.loads((OUT/'handoff-version.json').read_text())
pages=[]
def c(s):return '<code>'+html.escape(s)+'</code>'
def pre(s):return '<pre dir="ltr">'+html.escape(s.strip())+'</pre>'
def table(headers,rows):
 return '<table><thead><tr>'+''.join('<th>'+x+'</th>' for x in headers)+'</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+x+'</td>' for x in row)+'</tr>' for row in rows)+'</tbody></table>'
def note(s):return '<div class="note">'+s+'</div>'
def ul(items):return '<ul>'+''.join('<li>'+x+'</li>' for x in items)+'</ul>'
def page(title,body,kicker='راهنمای اجرایی فرانت‌کار'):
 pages.append((title,body,kicker))

page('راهنمای ساخت و اتصال قالب جدید',f'''
<div class="cover-label">COMMERCE PLATFORM / FRONTEND HANDBOOK</div>
<h1>از دریافت کد<br>تا فروشگاه متصل به پنل</h1>
<p class="cover-lead">راهنمای اجرایی فارسی برای توسعه‌دهنده فرانت؛ شامل دریافت پروژه با Git، تنظیم محیط، طراحی، اتصال داده و خرید، محتوای پنل، پیش‌نمایش، آزمون و تحویل.</p>
<div class="cover-pills"><span>Next.js مستقل</span><span>داده واقعی</span><span>محتوای قابل مدیریت</span><span>طراحی خارج از پنل</span></div>
<div class="cover-box"><b>مخاطب</b><p>فرانت‌کاری که React و Next.js را می‌شناسد، اما با ساختار داخلی این سیستم آشنا نیست.</p><b>هدف تحویل</b><p>یک فرانت اختصاصی که نمایش محصول، سبد و خرید و تغییر محتوا از پنل در آن واقعاً کار کند؛ همراه کد، قرارداد محتوا و شواهد تست.</p></div>
<p class="date">نسخه سند: ۱.۰ · تاریخ بررسی: ۲۰۲۶/۱۲/۰۷</p>
<p class="small">مبنای فنی: سورس محلی هسته {c(meta['core_local_commit'][:7])} و کیت مستقل ضمیمه با commit {c(meta['starter_commit'][:7])}. مشخصات انتشار و دریافت در صفحات ۳ و ۴ آمده است.</p>
''','راهنمای تحویل پروژه')

page('نقشه راه و روش استفاده از سند',table(['مرحله','صفحه','خروجی مورد انتظار'],[
('دریافت پروژه و بررسی نسخه','۳–۴','clone موفق و تشخیص تفاوت هسته و فرانت'),
('آماده‌سازی محیط و تنظیم اتصال','۵–۶','فرانت محلی متصل به API آزمایشی'),
('معماری و نقشه فایل‌ها','۷–۸','شناخت مسیرها و قرارداد داده'),
('اتصال داده و خرید','۹–۱۲','محصول، ورود، سبد و تسویه واقعی'),
('اتصال محتوای پنل؛ مثال کامل','۱۳–۱۶','تغییر محتوا از پنل تا نمایش'),
('پیش‌نمایش، سئو و ارتقای قالب','۱۷–۱۹','نمایش یکسان و حفظ محتوای مدیر'),
('طراحی و آزمون پذیرش','۲۰–۲۱','تأیید رفتار و ظاهر روی حالت‌های واقعی'),
('تحویل، استقرار و رفع خطا','۲۲–۲۴','سورس، بسته نصب و مسئولیت روشن'),
])+'''
<h3>ترتیب پیشنهادی اجرای پروژه</h3>
<p>ابتدا پروژه را از Git باز کنید و اتصال API را ثابت کنید. سپس فقط یک صفحه محصول با خرید آزمایشی و یک بخش قابل ویرایش از پنل را کامل کنید. پس از تأیید این دو مسیر، طراحی صفحات دیگر را ادامه دهید.</p>
<h3>قواعد خواندن مثال‌ها</h3>
'''+ul([
'تمام دامنه‌های example.com و نام‌های YOUR_ACCOUNT نمونه‌اند؛ آن‌ها را با اطلاعات واقعی پروژه جایگزین کنید.',
'مسیر فایل‌ها از ریشه پروژه فرانت مستقل است؛ مسیرهای backend و contracts فقط در مخزن هسته قرار دارند.',
'قطعه‌کدهای افزایشی را به فایل موجود اضافه کنید. جایگزین‌کردن کل manifest یا registry با یک قطعه کوتاه، سایر بخش‌ها را حذف می‌کند.',
'در فایل‌های JSON کامنت ننویسید. نام و نسخه قالب باید در همه اسناد هماهنگ باشند.',
'بررسی ساختار و بیلد، جای تست ورود، سفارش و پرداخت را نمی‌گیرد.'
])+note('این سند، راهنمای پیاده‌سازی و تحویل است. وجود کیت یا موفقیت build، تأیید آماده‌بودن نصب مقصد یا اتصال کامل خرید نیست.'))

page('لینک Git و وضعیت واقعی انتشار',f'''
<h3>مخزن عمومی هسته؛ لینک قابل کلیک</h3>
<p class="url"><a href="{meta['repository']}">{meta['repository']}</a></p>
<p>این مخزن شامل بک‌اند، پنل، قراردادها و ابزار ساخت پروژه مستقل است. مخزن اختصاصی قالب مشتری هنوز روی GitHub ایجاد یا منتشر نشده است.</p>
<h3>تفاوت مهم نسخه‌ها در زمان تهیه PDF</h3>
'''+table(['مورد','نسخه / وضعیت'],[
('نسخه عمومی بررسی‌شده main',c(meta['public_core_commit'])),
('نسخه محلی بررسی‌شده برای امکانات جدید',c(meta['core_local_commit'])),
('commit پروژه فرانت در Git bundle ضمیمه',c(meta['starter_commit'])),
])+'''
<p>نسخه عمومی بررسی‌شده، همه دستورها و امکانات جدید کیت این راهنما را ندارد. مثلاً سازنده قدیمی هنوز register/activate مستقیم را معرفی می‌کند؛ کیت ضمیمه از setup/init/deliver و مسیر نصب مدیریت‌شده استفاده می‌کند.</p>
'''+note('برای شروع مطابق همین سند، از Git bundle مستقل ضمیمه استفاده کنید. clone کردن main عمومی به‌تنهایی، تضمین نمی‌کند همین نسخه کیت یا انتقال صفحات را داشته باشید.')+'''
<h3>خواندن هسته از GitHub؛ برای مطالعه قراردادها</h3>
'''+pre('''
git clone https://github.com/amanc1361/commerce-platform.git commerce-core
cd commerce-core
git switch --detach 9b2f8dc3f4bfe2fce98ffe6739037518ef748161
git rev-parse HEAD
''')+'''
<p class="small">لینک ثابت نسخه عمومی: <a href="https://github.com/amanc1361/commerce-platform/tree/9b2f8dc3f4bfe2fce98ffe6739037518ef748161">مشاهده سورس نسخه بررسی‌شده</a>. این فرمان، پروژه فرانت مشتری را ایجاد نمی‌کند. برای اجرای فرانت، صفحه بعد را دنبال کنید.</p>
''')

page('دریافت پروژه فرانت با Git؛ مسیر قابل اجرا',f'''
<p>همراه این PDF، فایل {c('commerce-frontend-starter.bundle')} را دریافت کنید. این فایل یک مخزن Git مستقل و کامل از کیت فرانت است؛ به checkout هسته یا تاریخچه آن وابسته نیست.</p>
<p>بسته Git و ZIP سورس در قسمت پیوست‌های خود PDF (Attachments) هم قرار دارند. آن‌ها را ابتدا ذخیره کنید. اگر نمایشگر PDF شما پیوست‌ها را نشان نمی‌دهد، از ZIP تحویل همراه استفاده کنید.</p>
<h3>۱. clone از فایل Git ضمیمه</h3>
<p>ترمینال را در پوشه‌ای باز کنید که bundle داخل آن است:</p>
'''+pre('''
git clone --branch main ./commerce-frontend-starter.bundle client-shop
cd client-shop
git rev-parse HEAD
git status
''')+f'''
<p>شناسه خروجی باید با {c(meta['starter_commit'])} برابر باشد. clone همین فایل در تهیه این راهنما بررسی شده است.</p>
<h3>۲. remote اختصاصی قالب را بعداً تنظیم کنید</h3>
<p>origin اولیه به فایل bundle اشاره می‌کند. پس از آنکه مالک پروژه یک مخزن واقعی قالب ساخت و دسترسی داد:</p>
'''+pre('''
git remote rename origin starter-bundle
git remote add origin https://github.com/YOUR_ORG/client-shop.git
# Only after the owner creates this repository and grants access:
git push -u origin main
''')+'''
<p class="small">آدرس YOUR_ORG/client-shop یک نمونه است و در زمان تهیه سند ایجاد نشده است. push بالا انتشار کد است و باید با مجوز مالک پروژه انجام شود.</p>
<h3>اگر Git bundle در دسترس نبود</h3>
<p>فایل ZIP کیت مستقل را استخراج کنید. همان سورس و راهنما داخل آن است؛ اما برای حفظ تاریخچه از bundle استفاده کنید. ZIP سورس را در قسمت نصب قالب پنل بارگذاری نکنید.</p>
'''+note('برای فرانت‌کار، Git و Node.js کافی‌اند. Python، مخزن هسته و Docker برای شروع طراحی لازم نیستند. Docker و دسترسی رجیستری فقط در مسیر انتشار ایمیج مطرح می‌شوند.'))

page('پیش‌نیازها و برگه تحویل محیط آزمایشی',table(['اطلاعات لازم از مسئول سیستم','نمونه / معیار آماده‌بودن'],[
('API عمومی آزمایشی',c('https://api-sandbox.example.com/api/v1')),
('مبدأ پنل',c('https://admin-sandbox.example.com')),
('دامنه فرانت آزمایشی','قابل دسترس از دستگاه طراح و سیستم پیش‌نمایش'),
('نسخه هسته و SDK','شناسه نسخه یا commit مشخص و سازگاری تأییدشده'),
('محصولات تست','ساده، تنوع‌دار، ناموجود، بدون قیمت و استعلامی'),
('ورود مشتری','OTP آزمایشی یا راه ورود مورد تأیید مسئول سیستم'),
('ارسال و پرداخت آزمایشی','روش ارسال فعال و سناریوی پرداخت تست'),
('محتوای پنل','حساب محدود ویرایش محتوا یا همراهی مسئول پنل'),
('مسئول رفع خطای API','نام و مسیر گزارش خطا، بدون ارسال اطلاعات خصوصی')
])+'''
<h3>نصب ابزارهای دستگاه طراح</h3>
'''+pre('''
node --version
npm --version
git --version
''')+'''
<p>Node.js باید حداقل نسخه ۲۴ باشد. نسخه دقیق وابستگی‌های برنامه از package-lock.json می‌آید؛ Next.js و React را خودسرانه به نسخه دیگری تغییر ندهید.</p>
<h3>مرز مسئولیت</h3>
<p>فعال‌کردن پیامک، تنظیم درگاه، ایجاد داده تست، مهاجرت دیتابیس، اعتماد به رجیستری و نصب worker بر عهده مسئول سیستم است. فرانت‌کار باید رابط، اتصال به قرارداد موجود و آزمون رفتار را انجام دهد.</p>
'''+note('محیط محلی localhost روی کامپیوتر فرانت‌کار به سرور شما اشاره نمی‌کند. برای فرد بیرون از میزبان، نشانی شبکه یا دامنه واقعی لازم است. در این سند، آماده‌بودن یک sandbox عمومی فرض نشده است.'))

page('راه‌اندازی و تنظیم متغیرهای محیطی',pre('''
cd client-shop
npm run commerce:setup -- --api https://api-sandbox.example.com/api/v1
npm run commerce:init -- --id client-shop --name "قالب مشتری" --version 1.0.0
npm run dev
''')+'''
<p>سایت محلی در <a href="http://localhost:3000">http://localhost:3000</a> باز می‌شود. setup وابستگی‌ها را با npm ci نصب و فایل .env.local را فقط در صورت نبود آن می‌سازد. اگر فایل از قبل وجود دارد، تنظیمات آن را دستی بررسی کنید.</p>
'''+pre('''
INTERNAL_API_URL=https://api-sandbox.example.com/api/v1
PUBLIC_URL=http://localhost:3000
ADMIN_ORIGIN=https://admin-sandbox.example.com
STOREFRONT_THEME=client-shop
COMMERCE_DESIGN_MODE=1
STOREFRONT_VERIFY_URL=http://localhost:3000
''')+table(['متغیر','کاربرد'],[
(c('INTERNAL_API_URL'),'ارتباط سمت سرور و مقصد پروکسی API؛ در bundle مرورگر منتشر نشود.'),
(c('PUBLIC_URL'),'مبدأ فرانت برای لینک‌ها و metadata؛ در نصب واقعی دامنه سایت است.'),
(c('ADMIN_ORIGIN'),'مبدأ مجاز پنل برای قاب پیش‌نمایش و inspector.'),
(c('STOREFRONT_VERIFY_URL'),'نشانی برنامه در حال اجرا برای بررسی اتصال؛ معمولاً همان فرانت محلی.'),
(c('COMMERCE_DESIGN_MODE'),'فقط در development از فایل‌های طراحی محلی استفاده می‌شود؛ production از هسته می‌خواند.')
])+note('رمز مدیر، رمز دیتابیس، کلید پرداخت یا کلید خصوصی را داخل پروژه فرانت قرار ندهید. حساب محدود محتوا برای آزمون پنل نیز از ورود عمومی مشتری جداست.'))

page('معماری ارتباط؛ چه چیزی به چه چیزی وصل می‌شود؟', '''
<div class="flow"><b>مرورگر مشتری</b><span>رابط و تعاملات React</span><em>↓ /api/v1 و /media</em><b>سرور مستقل Next.js</b><span>SSR، proxy.ts، SDK و قالب</span><em>↓ INTERNAL_API_URL</em><b>هسته فروشگاه</b><span>کاتالوگ، احراز هویت، سبد، سفارش و پرداخت</span></div>
'''+table(['لایه','مسئولیت'],[
('پروژه قالب','JSX، CSS، واکنش‌گرایی، فیلدهای محتوایی و نمایش حالت‌ها'),
('SDK سمت سرور','خواندن داده عمومی، نسخه محتوا، قرارداد قالب و پیش‌نمایش'),
('SDK مرورگر','نشست مشتری، درخواست‌ها، سبد مهمان و عملیات تعاملی'),
('پنل مدیریت','ویرایش داده‌های تجاری و محتوای معرفی‌شده؛ بدون طراحی صفحات'),
('هسته','اعتبارسنجی، موجودی، محاسبات سفارش و تأیید وضعیت پرداخت')
])+'''
<h3>قواعدی که باید حفظ شوند</h3>
'''+ul([
'مرورگر API را از همان دامنه فرانت صدا بزند؛ proxy.ts را بدون جایگزین آزموده‌شده حذف نکنید.',
'SDK هدر X-Commerce-Client: storefront را برای جداسازی نشست مشتری از مدیر استفاده می‌کند.',
'توکن مشتری با منطق موجود نگهداری و refresh می‌شود؛ سامانه ورود موازی نسازید.',
'داده خصوصی حساب، سبد، سفارش و پیش‌نمایش وارد کش مشترک محصولات نشود.',
'قالب مستقیم به دیتابیس متصل نمی‌شود.'
]))

page('نقشه فایل‌ها و ترتیب پیشنهادی توسعه',table(['مسیر در فرانت مستقل','کاربرد و محدوده تغییر'],[
(c('theme/index.tsx'),'registry کامپوننت‌ها، Header و Footer و جایگزینی ظاهر بخش‌ها'),
(c('theme/theme.css'),'استایل اختصاصی قالب'),
(c('theme/manifest.json'),'شناسنامه قالب و تعریف فیلدهای قابل ویرایش'),
(c('theme/pages.json'),'ساختار محلی خانه، محصول و دسته'),
(c('theme/content-pages.json'),'صفحات اختصاصی مانند about و guide'),
(c('theme/page-mappings.json'),'نگاشت انتقال محتوای نسخه قبلی به جدید'),
(c('theme/capabilities.json'),'مسیرهای واقعی پشتیبانی‌شده در برنامه'),
(c('app/'),'مسیرها، metadata و صفحات Next.js'),
(c('components/'),'اجزای نمایش و عملیات خرید'),
(c('lib/data.ts'),'ورودی مشترک داده SSR و انتخاب حالت طراحی'),
(c('lib/api.ts'),'SDK مرورگر با درخواست هم‌مبدأ'),
(c('proxy.ts'),'عبور API و رسانه به هسته'),
(c('app/api/commerce/manifest/route.ts'),'معرفی شناسنامه، registry، صفحات و نسخه‌های واقعی نصب‌شده')
])+'''
<h3>اولین برش قابل تحویل</h3>
<p>یک محصول واقعی را نمایش دهید، تنوع واقعی را به سبد اضافه کنید و یک صفحه درباره ما را از پنل ویرایش و منتشر کنید. پس از تأیید این دو مسیر، سایر صفحات طراحی شوند.</p>
'''+note('اگر قالب آماده دارید، کامپوننت‌ها و استایل آن را منتقل کنید و داده را به همان props وصل کنید. انتقال HTML/CSS به‌تنهایی، اتصال خرید یا مدیریت محتوا ایجاد نمی‌کند.'))

page('دریافت داده واقعی و اتصال کارت محصول',pre('''
import { commerce } from '@/lib/data';

const store = await commerce.getStore();
const categories = await commerce.getCategories();
const products = await commerce.getProducts('', 12, '', 0);
const product = await commerce.getProduct(slug);
''')+'''
<p>امضای getProducts به‌ترتیب دسته، تعداد، عبارت جست‌وجو و offset است. برای فیلترهای بیشتر، پارامترهای پشتیبانی‌شده API را از قرارداد بخوانید؛ API یا پارامتر جدید اختراع نکنید.</p>
'''+table(['فیلد واقعی','رفتار مورد انتظار رابط'],[
(c('id / slug'),'شناسه برای عملیات؛ slug برای مسیر صفحه'),
(c('name / image / images'),'نام، تصویر اصلی و گالری؛ حالت نبود تصویر هم طراحی شود'),
(c('price.amount / price.currency'),'مبلغ API ریال است؛ قیمت null با صفر یکسان نیست'),
(c('purchasable / saleStatus'),'فعال‌بودن دکمه خرید و نمایش استعلام یا ناموجود'),
(c('variants'),'انتخاب تنوع، قیمت و امکان خرید همان تنوع'),
(c('shortDescription / specifications'),'معرفی کوتاه و مشخصات با داده واقعی')
])+'''
<h3>برای هر کارت، حداقل این حالت‌ها را پیاده کنید</h3>
'''+ul([
'قابل خرید، ناموجود و نیازمند استعلام، هرکدام پیام و رفتار جدا داشته باشند.',
'در محصول تنوع‌دار، دکمه سریع خرید نباید یک variant دلخواه انتخاب کند.',
'نمایش تومان فقط تبدیل نمایشی مبلغ ریال است؛ درخواست API همچنان مطابق قرارداد ارسال شود.',
'قیمت و موجودی داخل JSX ثابت نباشند و از کارت نمونه در خروجی نهایی استفاده نشود.',
'جست‌وجو و تغییر فیلتر باید نتایج، حالت خالی، خطا و صفحه‌بندی سازگار داشته باشند.'
])+note('typeهای کامل تجارت در @commerce/storefront-contract/commerce قرار دارند. نوع خلاصه و Partial مربوط به renderer جای بررسی قرارداد کامل محصول و تنوع را نمی‌گیرد.'))

page('صفحه محصول و بخش اجباری خرید', '''
<p>صفحه محصول در مسیر app/product/[slug]/page.tsx داده محصول و سند قالب را سمت سرور دریافت می‌کند. PageRenderer در components/page-renderer.tsx، جایگاه خرید و توضیحات محصول را به context بخش‌ها می‌دهد.</p>
<h3>الزام فعلی سند محصول</h3>
<p>سند محصول باید دقیقاً یک بخش قابل‌نمایش از نوع product-main داشته باشد. تغییر نام این نوع به نام دلخواه، با اعتبارسنجی فعلی سازگار نیست.</p>
'''+pre('''
{
  "id": "main",
  "type": "product-main",
  "settings": {}
}
''')+'''
<h3>ظاهر اختصاصی برای همان بخش</h3>
<p>کامپوننت زیر را به registry موجود اضافه کنید؛ سایر اجزا حفظ شوند. در حالت inheritance، تعریف استاندارد product-main را دوباره در manifest ننویسید.</p>
'''+pre('''
import type { SectionComponent } from '@commerce/storefront-contract';

const ProductMain: SectionComponent = ({ context }) => (
  <div className="client-product">
    <h1>{context.product?.name}</h1>
    <div>{context.purchase}</div>
    <div>{context.productDescription}</div>
  </div>
);

// In the existing theme sections object:
"product-main": ProductMain
''')+'''
<p>گالری، قیمت و انتخاب تنوع را با طراحی پروژه تکمیل کنید. اگر PageRenderer را دور می‌زنید و صفحه را مستقیم در app می‌سازید، تأمین purchase، metadata، داده ساختاریافته و سازگاری پیش‌نمایش مسئولیت صریح شماست.</p>
'''+note('منطق خرید در variant-purchase.tsx و add-to-cart.tsx نقطه شروع است. ابتدا ظاهر این اجزا را تغییر دهید و رفتار انتخاب تنوع، واحد فروش و اعتبارسنجی را حفظ کنید.'))

page('ورود مشتری و سبد خرید',pre('''
import { commerceBrowser } from '@/lib/api';

// Customer login:
await commerceBrowser.auth.requestOTP(phone);
await commerceBrowser.auth.verifyOTP(phone, code);

// Cart operations:
await commerceBrowser.cart.cart();
await commerceBrowser.cart.addCartItem({
  product_id: product.id,
  variant_id: selectedVariant.id,
  quantity: 1,
});
await commerceBrowser.cart.setCartQuantity(variantId, quantity);
await commerceBrowser.cart.removeCartItem(variantId);
''')+'''
<p>مثال بالا داخل handlerهای Client Component استفاده می‌شود. selectedVariant باید از داده واقعی انتخاب شده باشد. برای محصول ساده، از رفتار آماده پروژه استفاده کنید؛ شناسه ساختگی نسازید.</p>
<h3>رفتارهای ضروری</h3>
'''+ul([
'درخواست ورود و افزودن به سبد حالت busy و خطای قابل فهم داشته باشند و با کلیک تکراری چند بار اجرا نشوند.',
'SDK برای درخواست cart کاربر واردنشده، مسیر guest/cart را مدیریت می‌کند؛ این fallback را با منطق موازی جایگزین نکنید.',
'پس از تغییر تعداد یا حذف، خروجی واقعی API مبنای نمایش اقلام و مبالغ باشد.',
'پس از ورود مشتری، ادامه سبد مهمان و رفتار مرور مجدد اقلام در پروژه بررسی شود؛ ادغام را بدون تست فرض نکنید.',
'خطای کمبود موجودی، نشست منقضی، OTP اشتباه و خطای شبکه هرکدام مسیر بازیابی روشن داشته باشند.'
])+'''
<h3>فایل‌های مرجع داخل پروژه</h3>
<p>lib/api.ts، lib/shopping-cart.ts، components/add-to-cart.tsx، components/cart-client.tsx و اجزای ورود حساب را بررسی کنید. صفحه ورود مشتری با ورود کارمند پنل یکسان نیست.</p>
'''+note('برای طراحی کالاها توکن مدیر لازم نیست. برای آزمون تغییر محتوا از پنل، حساب محدود محتوا یا همراهی مسئول پنل لازم است؛ رمز مدیر اصلی را داخل فرانت نگهداری نکنید.'))

page('تسویه، ارسال، سفارش و نتیجه پرداخت',pre('''
const methods = await commerceBrowser.storefront.shippingMethods(
  subtotalRial,
  province
);

const order = await commerceBrowser.storefront.createOrder({
  address_id: addressId,
  shipping_method: shippingMethod,
  promotion_code: promotionCode,
  note,
  wallet_rial: walletRial,
}, idempotencyKey);
''')+'''
<h3>ترتیب اجرا</h3>
'''+ul([
'سبد معتبر، نشانی مشتری و استان را دریافت کنید؛ فهرست ارسال بر اساس اطلاعات جاری دریافت شود.',
'با تغییر نشانی، روش ارسال یا اقلام، هزینه و تخفیف دوباره بررسی شوند.',
'Idempotency-Key برای تلاش مجدد همان ثبت سفارش حفظ شود تا سفارش تکراری ساخته نشود؛ کلید را در هر کلیک مجدد بی‌دلیل عوض نکنید.',
'خروجی createOrder و payment_url مبنای ادامه مسیر است؛ فرانت مبلغ دلخواه یا URL درگاه اختراع نمی‌کند.',
'نتیجه پرداخت از وضعیت سفارش بک‌اند تأیید شود. پارامتر success در URL به‌تنهایی مدرک پرداخت نیست.',
'پرداخت موفق، ناموفق، انصراف، انتظار و بازگشت دیرهنگام مشتری را پوشش دهید.'
])+'''
<h3>نکته نمایشی مهم درباره ارسال</h3>
<p>مبلغ آنلاین صفر، همیشه به معنی ارسال رایگان نیست. اگر روش ارسال پس‌کرایه است، باید روشن نوشته شود «هزینه ارسال هنگام دریافت بسته توسط مشتری پرداخت می‌شود». عنوان را از سیاست واقعی روش ارسال و قرارداد مقصد تعیین کنید.</p>
'''+note('اجزای checkout موجود نقطه شروع‌اند؛ برچسب‌ها و رفتارهایشان باید برای سیاست پروژه بازبینی شوند. در بررسی سورس، بعضی نمایش‌های مبلغ صفر با عنوان رایگان دیده می‌شود؛ این موارد نباید بدون تطبیق با روش ارسال وارد تحویل نهایی شوند.'))

page('قرارداد محتوای پنل؛ سه اتصال لازم',table(['لایه','کار فرانت‌کار','اگر انجام نشود'],[
('۱. تعریف فیلد','ثبت نوع بخش و فیلدها در manifest','پنل فرم قابل اتکا برای آن محتوا ندارد'),
('۲. سند صفحه','قرار دادن بخش با id و settings در صفحه','بخش در آن صفحه وجود ندارد'),
('۳. کامپوننت','مصرف settings و ثبت همان type در registry','فرم پنل تغییر می‌کند، اما سایت تغییر نمی‌کند')
])+'''
<h3>انواع فیلد فعلی</h3>
<p>text، textarea، image، url، number، select و checkbox پشتیبانی می‌شوند. مقدار settings در سند به‌صورت رشته ذخیره می‌شود؛ برای مثال checkbox برابر "true" یا "false" است. helper readContent تبدیل نوع برخی فیلدها را انجام می‌دهد.</p>
<h3>محدودیت‌های قرارداد</h3>
'''+ul([
'آرایه‌های دلخواه و آبجکت‌های تو‌در‌تو خودکار به فرم پنل تبدیل نمی‌شوند.',
'blocks فعلی ساختار مشخص id، title و text دارند؛ برای repeatable پیچیده به توسعه قرارداد نیاز است.',
'در قرارداد فعلی تا ۴۰ بخش در یک سند و تا ۳۰ مورد تکراری در بخش پذیرفته می‌شود.',
'بخش‌های ارث‌بری‌شده از commerce:v1 را با type تکراری دوباره تعریف نکنید؛ ظاهر کامپوننت آن‌ها را می‌توانید جایگزین کنید.',
'اطلاعات تجاری مثل قیمت و موجودی از محصول می‌آیند؛ آن‌ها را به فیلد متنی مستقل قالب تبدیل نکنید.'
])+'''
<h3>فهرست توافق محتوا پیش از طراحی</h3>
<p>برای هر صفحه مشخص کنید: چه چیزی ثابت و متعلق به کد است، چه چیزی مدیر ویرایش می‌کند، کدام داده از محصول یا فروشگاه می‌آید و آیا ساختار در نسخه بعد ممکن است تغییر کند. این فهرست باید همراه سورس تحویل شود.</p>
'''+note('هیچ‌کدام از manifest، ثبت شناسنامه یا ZIP به‌تنهایی، JSX و داده را به هم وصل نمی‌کنند. مثال کامل سه‌قسمتی در صفحات بعد آمده است.'))

page('مثال کامل؛ ۱. تعریف بخش درباره ما', '''
<p>این مثال برای یک صفحه اختصاصی جدید است. فرض کنید هویت قالب را client-shop@1.0.0 تنظیم کرده‌اید. در theme/manifest.json، با حفظ بقیه اطلاعات و بخش‌ها، تعریف زیر را به آرایه sections اضافه کنید:</p>
'''+pre('''
{
  "type": "brand-intro",
  "label": "معرفی برند",
  "kinds": ["page"],
  "fields": [
    {
      "key": "heading",
      "label": "عنوان",
      "type": "text",
      "required": true
    },
    {
      "key": "body",
      "label": "متن معرفی",
      "type": "textarea"
    },
    {
      "key": "image",
      "label": "تصویر",
      "type": "image"
    }
  ]
}
''')+'''
<h3>قواعد نام‌گذاری این مثال</h3>
<p>brand-intro نوع بخش است؛ about-copy شناسه نمونه همین بخش در صفحه خواهد بود. این دو یکی نیستند. کلیدهای heading، body و image همان نام‌هایی‌اند که کامپوننت باید مصرف کند.</p>
<p>نام بخش، فیلدها و نسخه باید پایدار بمانند. تغییر فیلد در نسخه منتشرشده همان manifest مجاز نیست؛ برای ساختار جدید نسخه تازه بدهید.</p>
''')

page('مثال کامل؛ ۲. سند صفحه اختصاصی', '''
<p>در theme/content-pages.json، کلید about را اضافه کنید. اگر فایل از قبل صفحه دیگری دارد، آن‌ها را حفظ کنید. برای فایل خالی، کل محتوای زیر معتبر است:</p>
'''+pre('''
{
  "about": {
    "version": 1,
    "theme": "client-shop",
    "theme_version": "1.0.0",
    "seo": {
      "title": "درباره ما",
      "description": "معرفی فروشگاه"
    },
    "sections": [
      {
        "id": "about-copy",
        "type": "brand-intro",
        "settings": {
          "heading": "درباره فروشگاه",
          "body": "متن اولیه معرفی",
          "image": ""
        }
      }
    ]
  }
}
''')+'''
<p>در توسعه محلی، مسیر /pages/about با صفحات آماده پروژه قابل مشاهده است. در نصب واقعی، این صفحه باید از مسیر بسته قالب ایجاد و منتشر شده باشد. وجود آن در فایل محلی، انتشار عمومی در بک‌اند نیست.</p>
<h3>در این مثال چه چیزی مدیر تغییر می‌دهد؟</h3>
<p>عنوان، متن معرفی، تصویر و سئوی صفحه. ساختار JSX، فاصله‌ها، فونت، رنگ، موقعیت اجزا و رفتار responsive متعلق به کد فرانت هستند.</p>
'''+note('از کلیدهای معتبر لاتین، عدد، خط تیره و underscore استفاده کنید. theme و theme_version باید با manifest برابر باشند. تعریف صفحه محلی را به مخزن محتوای موازی یا localStorage تبدیل نکنید.'))

page('مثال کامل؛ ۳. کامپوننت و registry', '''
<p>فایل theme/sections/brand-intro.tsx را بسازید:</p>
'''+pre('''
import {
  safeURL,
  value,
  type SectionComponent,
} from '@commerce/storefront-contract';

export const BrandIntro: SectionComponent = ({ section, context }) => {
  const image = safeURL(value(section.settings.image, context));
  return (
    <article className="brand-intro">
      <div>
        <h1>{value(section.settings.heading, context)}</h1>
        <p>{value(section.settings.body, context)}</p>
      </div>
      {image && <img src={image} alt="" />}
    </article>
  );
};
''')+'''
<p>در theme/index.tsx، import و کلید registry را به کد موجود اضافه کنید:</p>
'''+pre('''
import { BrandIntro } from './sections/brand-intro';

// Keep the existing identity, Header, Footer and all other sections.
sections: {
  ...reference.sections,
  ...studioProductSections,
  // Keep the other existing custom sections here.
  "brand-intro": BrandIntro,
}
''')+'''
<p>این قسمت، قطعه افزایشی از شیء sections موجود است؛ آن را به‌عنوان فایل کامل کپی نکنید. سپس استایل brand-intro را در theme/theme.css با حالت موبایل و دسکتاپ کامل کنید.</p>
<p>در مثال واقعی، اگر تصویر معنای محتوایی دارد، فیلد متن جایگزین و استفاده از آن را هم به قرارداد اضافه کنید. تصویر تزئینی می‌تواند alt خالی داشته باشد.</p>
'''+note('پس از این سه مرحله، نمونه را با داده محلی ببینید؛ آزمون پنل هنوز باقی است: ذخیره پیش‌نویس، پیش‌نمایش، انتشار و مشاهده تغییر در سایت باید جداگانه انجام شوند.'))

page('پیش‌نمایش و اثبات اتصال به پنل',table(['حالت','منبع محتوا','آنچه باید تأیید شود'],[
('طراحی محلی','pages و content-pages در حالت development','ظاهر قالب با API واقعی کالاها'),
('پیش‌نمایش محتوای صفحه','پیش‌نویس ذخیره‌شده با توکن محدود','مقدار ویرایش‌شده پیش از انتشار'),
('پیش‌نمایش بسته جدید','محتوای عمومی قابل انتقال یا مقدار اولیه قالب','نسخه جدید و سازگاری آن پیش از تعویض سرویس'),
('سایت منتشرشده','اسناد منتشرشده بک‌اند','همان محتوا و طراحی تأییدشده')
])+'''
<h3>آزمون اولین بخش قابل مدیریت</h3>
'''+ul([
'در پنل /admin/theme-content صفحه را پیدا و عنوان و تصویر را تغییر دهید.',
'پیش‌نویس را ذخیره کنید؛ سایت عمومی نباید هنوز تغییر کند.',
'پیش‌نمایش را باز کنید؛ همان مقادیر ذخیره‌شده باید دیده شوند.',
'انتشار را تأیید و سایت عمومی را بررسی کنید؛ تغییر باید بدون بیلد دوباره فرانت دیده شود.',
'در صورت شکست هر مرحله، کد صفحه، registry، سند، نسخه manifest و منبع داده را بررسی کنید.'
])+'''
<h3>اگر صفحه را مستقیم در app طراحی کرده‌اید</h3>
<p>صفحه ثابت و مسیر پیش‌نمایش باید از کامپوننت مشترک استفاده کنند. پیش‌نمایش آماده پروژه از PageRenderer استفاده می‌کند؛ اگر app/about JSX دیگری دارد، پیش‌نمایش پنل خودکار همان صفحه را نمایش نمی‌دهد.</p>
'''+note('پیش‌نمایش پیش‌نویس خصوصی و پیش‌نمایش نصب بسته جدید، دو مسیر متفاوت‌اند. دیدن صفحه اصلی یک candidate به معنی بررسی پیش‌نویس خصوصی یا همه صفحات نیست. نشانی قابل دسترس پیش‌نمایش و ADMIN_ORIGIN باید با نصب مقصد هماهنگ باشند.'))

page('سئو، رسانه، کش و رندر سمت سرور',table(['موضوع','تعهد فرانت‌کار'],[
('رندر اولیه','نام، معرفی و داده اصلی محصول در HTML سمت سرور باشد.'),
('عنوان و توضیح','metadata از داده واقعی و سئوی صفحه یا محصول ساخته شود.'),
('Canonical','با PUBLIC_URL و نشانی واقعی صفحات هماهنگ باشد.'),
('Product JSON-LD','قیمت و وضعیت واقعی کالا؛ بدون اطلاعات ساختگی.'),
('Sitemap و robots','صفحات منتشرشده و سیاست noindex حفظ شوند.'),
('پیش‌نمایش و حساب','از نمایه‌سازی و کش مشترک خارج بمانند.'),
('تصویر و فونت','فایل‌های ضروری داخل پروژه، alt مناسب و اندازه نمایش صحیح.'),
('کش داده عمومی','SDK نسخه محتوای هسته را مصرف کند؛ کش سراسری دلخواه اضافه نشود.')
])+'''
<h3>مراجع داخل پروژه</h3>
<p>metadata صفحات آماده app، فایل‌های sitemap.ts و robots.ts، components/page-renderer.tsx و helperهای @commerce/next-storefront/seo را بررسی کنید. helperها جای تصمیم درباره canonical اختصاصی یا سیاست نمایه‌سازی را نمی‌گیرند.</p>
<h3>آزمون ضروری</h3>
<p>با غیرفعال‌کردن JavaScript، محتوای اصلی محصول باید در دسترس باشد. عنوان و canonical و داده ساختاریافته را از HTML خروجی بررسی کنید. درخواست‌های حساب و پیش‌نمایش نباید پاسخ مشترک کاربران دیگر را نشان دهند.</p>
'''+note('دریافت تمام محتوای اصلی صفحه در useEffect، فقط برای ساده‌کردن اتصال، الگوی مناسب این پروژه نیست. تعاملاتی مثل انتخاب تنوع می‌توانند Client Component باشند؛ بدنه محتوایی و داده اولیه محصول سمت سرور بمانند.'))

page('ارتقای قالب و حفظ محتوای مدیر', '''
<p>برای ارتقای ظاهری، شناسه بخش و کلید فیلدها را ثابت نگه دارید. اگر نوع بخش یا کلیدها عوض شوند، نگاشت لازم است. نمونه زیر برای صفحه about در theme/page-mappings.json است:</p>
'''+pre('''
{
  "page:about": {
    "section_map": {
      "old-copy": "about-copy"
    },
    "field_map": [
      {
        "from_section": "old-copy",
        "from_field": "title",
        "to_section": "about-copy",
        "to_field": "heading"
      }
    ]
  }
}
''')+'''
<p>فیلدهای هم‌نامِ بخش‌های هم‌شناسه و هم‌نوع می‌توانند منتقل شوند. در تغییر ساختار، مقصد هر مقدار قبلی باید مشخص باشد. دو مقدار مستقل نباید بی‌دلیل به یک فیلد مشترک نگاشت شوند.</p>
<h3>سناریوهای پذیرش ارتقا</h3>
'''+ul([
'متن، تصویر، سئو و موارد تکراری مدیر حفظ شوند؛ مقدار نمونه قالب روی آن‌ها نوشته نشود.',
'پیش‌نویس خصوصی با محتوای عمومی مخلوط نشود.',
'حذف مقصد یک مقدار، به گزارش ناسازگاری و توقف فعال‌سازی منجر شود.',
'پس از تغییر محتوای عمومی، پیش‌نمایش قدیمی بدون بررسی مجدد استفاده نشود.',
'بازگشت نسخه، تغییرات تازه مدیر را بی‌صدا بازنویسی نکند.'
])+note('این امکانات به هسته و worker جدید وابسته‌اند. نسخه worker مقصد برای تعریف صفحات همراه بسته باید حداقل ۰.۳ باشد. نسخه‌های قدیمی نصب مقصد را قبل از تحویل ارتقا و در محیط آزمایشی تأیید کنید.'))

page('کیفیت طراحی و رفتار کاربرپسند',table(['حوزه','حداقل معیار پذیرش'],[
('موبایل','بدون اسکرول افقی، دکمه قابل لمس، ورودی خوانا و عدم زوم ناخواسته فرم'),
('دسکتاپ','سلسله‌مراتب روشن، عرض خواندن مناسب و هماهنگی فاصله‌ها'),
('محصول','گالری، قیمت، انتخاب تنوع و وضعیت خرید واضح'),
('حالت انتظار','دکمه busy، پیام انتظار، جلوگیری از درخواست تکراری'),
('خطا','پیام قابل فهم، محل مرتبط و اقدام بازیابی مانند تلاش دوباره'),
('حالت خالی','توضیح نبود محصول یا سبد خالی و مسیر ادامه'),
('موفقیت','تأیید نتیجه واقعی عملیات و اقدام بعدی'),
('دسترس‌پذیری','label، فوکوس قابل مشاهده، کار با کیبورد و کنتراست مناسب'),
('RTL و اعداد','چیدمان فارسی، نمایش کنترل‌شده SKU و URL و مبلغ'),
('رسانه','حالت نبود تصویر، اندازه مناسب، alt و عدم جهش شدید چیدمان')
])+'''
<h3>روش بازبینی طراحی</h3>
<p>صفحه را با داده بلند، قیمت null، تصویر ناقص، تعداد زیاد تنوع و خطای شبکه بررسی کنید. فقط اسکرین‌شات صفحه پر و بی‌خطا کافی نیست. ظاهر واقعی مرورگر در موبایل و دسکتاپ مبنا باشد.</p>
<h3>توافق قبل از طراحی کامل</h3>
<p>ابتدا خانه، محصول و سبد را با طرح مرجع تأیید کنید. سپس فهرست، حساب، تسویه، صفحات محتوا و خطاها کامل شوند. هر تغییر طراحی باید اتصال داده و رفتارهای تأییدشده را حفظ کند.</p>
''')

page('جدول آزمون پذیرش؛ شرط تمام‌شدن کار',table(['سناریو','شاهد قابل تحویل'],[
('محصول ساده','نمایش داده و افزودن صحیح به سبد'),
('محصول تنوع‌دار','انتخاب variant، قیمت و موجودی همان variant'),
('ناموجود و استعلامی','عدم خرید اشتباه و متن واضح'),
('جست‌وجو و دسته','نتایج، فیلتر، صفحه‌بندی و حالت بدون نتیجه'),
('سبد مهمان','افزودن، تغییر تعداد، حذف و ادامه پس از ورود'),
('ورود مشتری','OTP درست و غلط، خروج و نشست منقضی'),
('نشانی و ارسال','روش‌های مجاز و مبلغ و توضیح ارسال صحیح'),
('تخفیف و ثبت سفارش','محاسبه مجدد و جلوگیری از سفارش تکراری'),
('پرداخت آزمایشی','موفق، ناموفق، انصراف و وضعیت سفارش بک‌اند'),
('محتوای پنل','تغییر متن و تصویر تا پیش‌نمایش و انتشار'),
('ارتقا و بازگشت','حفظ محتوا و جلوگیری از بازنویسی تغییر تازه'),
('سئو و موبایل','HTML سمت سرور، metadata، screenshots و نبود overflow')
])+'''
<h3>قالب گزارش هر آزمون</h3>
<p>محیط و نسخه، محصول یا صفحه آزمایش، مراحل، نتیجه مورد انتظار، نتیجه واقعی و تصویر یا شناسه سفارش تست را ثبت کنید. آزمون شبیه‌سازی‌شده و آزمون با API واقعی را جدا گزارش کنید.</p>
'''+note('در بررسی‌های پیشین، بیلد، برخی تست‌های واحد/دیتابیس و UI شبیه‌سازی‌شده انجام شده‌اند؛ اتصال کامل یک قالب جدید از ورود تا پرداخت واقعی اثبات نشده است. این جدول باید برای پروژه مشتری اجرا و تکمیل شود.'))

page('فرمان‌های بررسی و تحویل سورس',pre('''
npm run commerce:check
npm run typecheck
npm run build
''')+'''
<p>برای بررسی اتصال، برنامه توسعه را باز نگه دارید و در ترمینال دوم اجرا کنید:</p>
'''+pre('''
npm run commerce:connect
''')+'''
<p>فرمان تحویل، بررسی ساختار، TypeScript، build و ZIP سورس را انجام می‌دهد:</p>
'''+pre('''
npm run commerce:deliver
# Optional: also check the running development application
npm run commerce:deliver -- --connection
''')+table(['فرمان','چه چیزی را ثابت می‌کند؟','چه چیزی را ثابت نمی‌کند؟'],[
('commerce:check','ساختار محلی، تعریف فیلدها و وجود مسیر اعلام‌شده','درستی خرید یا نمایش همه داده‌ها'),
('commerce:connect','تطابق شناسنامه و registry و دسترسی اولیه API','ورود، سبد، پنل یا پرداخت انتهابه‌انتها'),
('build / typecheck','قابلیت ساخت و سازگاری نوعی','درستی منطق تجاری و تنظیمات مقصد'),
('commerce:deliver','ساخت سورس قابل تحویل پس از بررسی‌ها','نصب خودکار، انتشار یا آماده‌بودن سرور')
])+'''
<p>خروجی سورس: dist/client-shop-1.0.0-source.zip. فایل‌های خصوصی محیطی، node_modules و خروجی build داخل آن نیستند. مخزن Git قالب، lockfile، جدول فیلدهای محتوایی، گزارش آزمون و تصاویر باید همراه تحویل باشند.</p>
''')

page('بسته قابل نصب و مسئولیت استقرار', '''
<p>این مرحله برای فرد دارای Docker و دسترسی انتشار رجیستری است. طراح می‌تواند فقط سورس بررسی‌شده را تحویل دهد و این مرحله را مسئول استقرار انجام دهد.</p>
'''+pre('''
docker login ghcr.io -u YOUR_ACCOUNT
npm run commerce:deliver -- --image ghcr.io/YOUR_ACCOUNT/client-shop:1.0.0
''')+'''
<p>نام حساب و مسیر واقعی با حروف مجاز رجیستری جایگزین شوند. نسخه tag باید با manifest برابر باشد. تصویر واقعی معرفی قالب در theme/preview.webp لازم است. این فرمان ایمیج را build و push می‌کند؛ فقط با مجوز انتشار اجرا شود.</p>
'''+table(['خروجی','کاربرد'],[
(c('dist/client-shop-1.0.0-source.zip'),'سورس قابل تحویل به مسئول استقرار؛ قابل نصب مستقیم پنل نیست.'),
(c('dist/theme-package.zip'),'هویت نسخه، digest ایمیج، شناسنامه، تصویر و تعریف صفحات؛ برای ورود به پنل.'),
('ایمیج رجیستری','برنامه Next.js قابل اجرا؛ باید از میزبان فروشگاه قابل دریافت باشد.')
])+'''
<h3>مراحل مسئول سیستم</h3>
'''+ul([
'نسخه سازگار هسته و پنل و worker، پشتیبان و امکان بازگشت را تأیید کند.',
'رجیستری همین قالب را در فهرست اعتماد worker قرار دهد؛ دسترسی خواندن رجیستری خصوصی فراهم باشد.',
'PUBLIC_URL، ADMIN_ORIGIN، ADMIN_STOREFRONT_URL، TLS، مسیر API و رسانه و پیش‌نمایش را تنظیم کند.',
'در /admin/theme-content بسته را وارد، آماده و گزارش سازگاری را بررسی کند.',
'صفحات هدف را انتخاب، پیش‌نمایش کند و سپس فعال‌سازی را تأیید کند.',
'بعد از تعویض سرویس، صفحات، محتوا، ورود و خرید آزمایشی را دوباره بررسی کند.'
])+note('قالب نباید پنل یا دیتابیس را جایگزین کند. قبل از تأیید سازگاری، ارتقای قالب روی فروشگاه اصلی انجام نشود. Git و ZIP سورس جای ایمیج و تنظیم عملیاتی مقصد را نمی‌گیرند.'))

page('رفع خطا، مسئولیت‌ها و برگه تحویل نهایی',table(['نشانه','اولین بررسی','مسئول اصلی'],[
('clone مخزن نمونه ناموفق','آدرس واقعی، دسترسی و وجود مخزن اختصاصی','مالک پروژه'),
('دستور setup یا deliver وجود ندارد','نسخه قدیمی Git دریافت شده؛ bundle ضمیمه را بررسی کنید','فرانت / تحویل‌دهنده'),
('fetch failed / connection refused','API، شبکه، TLS و INTERNAL_API_URL','بک‌اند / استقرار'),
('فرم پنل تغییر می‌کند اما سایت نه','hardcode، منبع محتوا، registry و انتشار','فرانت'),
('پیش‌نمایش متفاوت از سایت','اشتراک کامپوننت و مسیر preview و نسخه سند','فرانت / هسته'),
('Page … is not implemented','capabilities با فایل واقعی route هماهنگ نیست','فرانت'),
('محتوا مقصد ندارد','شناسه قدیمی و نگاشت بخش یا فیلد','فرانت / مسئول محتوا'),
('نسخه شناسنامه متفاوت است','manifest، ایمیج، endpoint و نسخه ثبت‌شده','فرانت / استقرار'),
('ورود یا سبد خطا دارد','proxy، نشست مشتری، OTP و شبکه','فرانت / بک‌اند'),
('صفر بودن ارسال با عنوان اشتباه','سیاست واقعی ارسال رایگان یا پس‌کرایه','فرانت / مسئول فروشگاه')
])+'''
<h3>برگه تحویل نهایی</h3>
<p>نام پروژه و قالب: …………… · نسخه قالب: …………… · commit فرانت: ……………</p>
<p>نسخه هسته/worker مقصد: …………… · API آزمایشی: …………… · دامنه فرانت: ……………</p>
<p>لینک مخزن واقعی قالب: …………… · نام بسته نصب و digest: ……………</p>
<p>مسئول فرانت: …………… · مسئول بک‌اند: …………… · مسئول انتشار: ……………</p>
<p>نتیجه آزمون پنل، خرید و بازگشت: …………… · موارد بررسی‌نشده: ……………</p>
<p class="small">مرجع کد: مخزن عمومی لینک‌شده در صفحه ۳؛ قراردادهای storefront و theme در پوشه contracts هسته؛ SDK و کامپوننت‌های کیت ضمیمه. این PDF هیچ رمز، توکن یا کلید خصوصی همراه ندارد.</p>
''')

font=base64.b64encode((ROOT/'admin/public/assets/sans-fa.woff').read_bytes()).decode()
bold=base64.b64encode((ROOT/'admin/public/assets/sans-fa-bold.woff').read_bytes()).decode()
css=f"""
@font-face{{font-family:Guide;src:url(data:font/woff;base64,{font});font-weight:400}}
@font-face{{font-family:Guide;src:url(data:font/woff;base64,{bold});font-weight:700}}
@page{{size:A4;margin:16mm 16mm 14mm}}
*{{box-sizing:border-box}}html,body{{margin:0;padding:0}}body{{font-family:Guide,Tahoma,sans-serif;font-size:10pt;line-height:1.85;color:#203640;background:white;direction:rtl}}
.page{{position:relative;min-height:265mm;padding-bottom:13mm;break-after:page;page-break-after:always}}.page:last-child{{break-after:auto;page-break-after:auto}}
.running{{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #dce5e6;padding:0 0 8px;margin-bottom:22px;font-size:8pt;color:#657b82}}
.chapter{{font-size:8pt;color:#14766c;margin-bottom:6px;letter-spacing:.03em}}h2{{font-size:20pt;line-height:1.6;margin:0 0 17px;font-weight:700}}h3{{font-size:11.2pt;margin:17px 0 7px;color:#116c64}}p{{margin:8px 0;orphans:3;widows:3}}ul{{margin:8px 0;padding-right:20px}}li{{margin:6px 0}}a{{color:#106e66;text-decoration:none;overflow-wrap:anywhere}}
code{{font-family:Consolas,'Courier New',monospace;font-size:8.4pt;direction:ltr;unicode-bidi:isolate;display:inline-block;background:#f2f6f7;padding:1px 5px;border-radius:3px;max-width:100%;overflow-wrap:anywhere}}
pre{{direction:ltr;text-align:left;white-space:pre-wrap;overflow-wrap:anywhere;font-family:Consolas,'Courier New',monospace;font-size:8.7pt;line-height:1.6;color:#173946;background:#f0f5f6;border:1px solid #dce7e9;border-right:3px solid #238779;border-radius:6px;padding:12px 14px;margin:12px 0;break-inside:avoid;unicode-bidi:plaintext}}
table{{width:100%;border-collapse:collapse;table-layout:fixed;margin:12px 0;font-size:9pt;break-inside:auto}}th{{background:#eaf3f1;text-align:right;font-size:9pt;color:#165c55}}th,td{{border:1px solid #dae5e5;padding:8px 10px;vertical-align:top;overflow-wrap:anywhere}}tr{{break-inside:avoid}}thead{{display:table-header-group}}
.note{{background:#fffaf0;border:1px solid #ebdfbc;border-right:3px solid #bc9a43;border-radius:5px;padding:11px 13px;font-size:9pt;line-height:1.85;margin:15px 0;break-inside:avoid}}
.small{{font-size:8.5pt;color:#60737b}}.url{{direction:ltr;text-align:left;font-size:11pt;padding:12px;background:#edf5f2;border-radius:6px;word-break:break-all}}
.footer{{position:absolute;bottom:0;left:0;right:0;border-top:1px solid #dce5e6;padding-top:7px;display:flex;justify-content:space-between;font-size:8pt;color:#6b8086}}
h1{{font-size:36pt;line-height:1.75;color:#153a42;letter-spacing:-.7px;margin:25px 0 18px}}.cover-label{{font-size:9pt;letter-spacing:.1em;color:#1a8375;direction:ltr;text-align:right;margin-top:30px}}.cover-lead{{font-size:13pt;line-height:2;color:#647a81}}.cover-pills{{display:flex;gap:8px;flex-wrap:wrap;margin:25px 0}}.cover-pills span{{border:1px solid #d4e5e0;background:#f2f8f6;padding:4px 10px;border-radius:5px;font-size:9pt}}.cover-box{{margin:25px 0;background:#eef5f3;border:1px solid #d7e6df;border-radius:8px;padding:19px}}.cover-box p{{margin:5px 0 15px}}.date{{font-size:10pt;color:#317c70}}.flow{{display:grid;grid-template-columns:1fr;text-align:center;gap:4px;background:#eff6f5;padding:16px;border:1px solid #d6e5e2;border-radius:8px}}.flow b{{color:#175b52}}.flow span{{font-size:9pt}}.flow em{{font-size:9pt;color:#79928e;font-style:normal;padding:5px}}
.compact{{font-size:9pt;line-height:1.72}}.compact table{{font-size:8.3pt}}.compact th,.compact td{{padding:6px 8px}}.compact h2{{font-size:18pt}}.compact pre{{font-size:8.1pt;line-height:1.5}}
"""
sections=[]
for i,(title,body,kicker) in enumerate(pages,1):
 sections.append(f'<section class="page" id="page-{i}"><div class="running"><span>Commerce Platform · راهنمای فرانت‌کار</span><span>نسخه ۱.۰</span></div><div class="chapter">{kicker} · {str(i).translate(str.maketrans("0123456789","۰۱۲۳۴۵۶۷۸۹"))}</div><h2>{title if i>1 else ""}</h2><div class="body">{body}</div><div class="footer"><span>طراحی مستقل · اتصال واقعی · تحویل قابل بررسی</span><span>صفحه {i} از {len(pages)}</span></div></section>')
doc='<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>راهنمای کامل توسعه فرانت Commerce Platform</title><style>'+css+'</style></head><body>'+''.join(sections)+'</body></html>'
(OUT/'frontend-developer-guide.fa.html').write_text(doc)
print('Prepared',len(pages),'chapters:',OUT/'frontend-developer-guide.fa.html')
