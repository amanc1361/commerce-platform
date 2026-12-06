export const adminNavigation = {
  seo: { label: "مرکز سئو", description: "بررسی صفحات و اصلاح گروهی سئو" },
  "theme-content": { label: "محتوای قالب", description: "محتوای صفحات و انتشار قالب مستقل" },
  history: { label: "تاریخچه تغییرات", description: "تغییرات داخلی محصولات و سفارش‌ها" },
  dashboard: { label: "داشبورد", description: "نمای کلی فروشگاه" },
  customers: { label: "پرونده مشتریان", description: "جست‌وجوی مشتری و سابقه خرید" },
  orders: { label: "سفارش‌ها", description: "پیگیری و ارسال" },
  products: { label: "محصولات", description: "کاتالوگ و قیمت" },
  inventory: { label: "موجودی", description: "انبار و گردش کالا" },
  promotions: { label: "تخفیف‌ها", description: "کمپین و کد تخفیف" },
  returns: { label: "مرجوعی‌ها", description: "درخواست و بازپرداخت" },
  reviews: { label: "نقد و امتیاز", description: "بررسی نظرها" },
  content: { label: "مدیریت محتوا", description: "بنرها، صفحات و محصولات منتخب" },
  access: { label: "کاربران و دسترسی", description: "حساب‌ها و نقش‌ها" },
  imports: { label: "ایمپورت داده", description: "ورود گروهی داده" },
  settings: { label: "تنظیمات سرویس‌ها", description: "پرداخت و پیامک" },
  store: { label: "تنظیمات فروشگاه", description: "شناسنامه عمومی و روش‌های ارسال" },
} as const;

export type AdminSection = Exclude<keyof typeof adminNavigation, "dashboard">;
