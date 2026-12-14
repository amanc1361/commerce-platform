export const adminNavigation = {
  seo: { label: "مرکز سئو", description: "بررسی صفحات و اصلاح گروهی سئو" },
  "theme-content": { label: "ویرایش فروشگاه", description: "تصاویر، متن و صفحات فروشگاه" },
  history: { label: "تاریخچه تغییرات", description: "تغییرات داخلی محصولات و سفارش‌ها" },
  dashboard: { label: "داشبورد", description: "نمای کلی فروشگاه" },
  customers: { label: "پرونده مشتریان", description: "جست‌وجوی مشتری و سابقه خرید" },
  orders: { label: "سفارش‌ها", description: "پیگیری و ارسال" },
  products: { label: "محصولات", description: "کاتالوگ و قیمت" },
  inventory: { label: "موجودی", description: "انبار و گردش کالا" },
  promotions: { label: "تخفیف‌ها", description: "کمپین و کد تخفیف" },
  returns: { label: "مرجوعی‌ها", description: "درخواست و بازپرداخت" },
  reviews: { label: "نقد و امتیاز", description: "بررسی نظرها" },
  content: { label: "ویرایش فروشگاه", description: "صفحات ثابت، مجموعه‌ها و اسلایدها" },
  access: { label: "کاربران و دسترسی", description: "حساب‌ها و نقش‌ها" },
  imports: { label: "ورود گروهی اطلاعات", description: "ورود گروهی داده" },
  settings: { label: "پرداخت و سرویس‌ها", description: "درگاه پرداخت، پیامک و اتصال‌ها" },
  store: { label: "مشخصات و ارسال", description: "اطلاعات فروشگاه و روش‌های ارسال" },
} as const;

export type AdminSection = Exclude<keyof typeof adminNavigation, "dashboard">;

export type AdminKey = keyof typeof adminNavigation;
const required = {
  seo: ["catalog.read","content.read"],
  "theme-content": ["content.read"],
  history: [], dashboard: ["analytics.read"], customers: ["customers.read"], orders: ["orders.read"],
  inventory: ["catalog.read"], products: ["catalog.read"], promotions: ["promotions.read"],
  returns: ["returns.read"], reviews: ["reviews.read"], content: ["content.read"],
  imports: ["imports.read"], access: ["users.read","roles.read"], settings: ["settings.read"],
  store: ["settings.read"],
} satisfies Record<keyof typeof adminNavigation,string[]>;

export const groups: {label:string;keys:AdminKey[]}[] = [
  { label: "فروش و مشتریان", keys: ["dashboard", "orders", "returns", "customers", "reviews"] },
  { label: "کالا و انبار", keys: ["products", "inventory", "imports"] },
  { label: "بازاریابی", keys: ["promotions", "seo"] },
  { label: "فروشگاه اینترنتی", keys: ["theme-content"] },
  { label: "تنظیمات", keys: ["store", "settings", "access", "history"] },
];


// Derived tools such as SEO and history are secondary to a role’s own workspace.
export function allowedSections(permissions:readonly string[]):AdminKey[]{
  const allowed=(key:AdminKey)=>key==="seo"
    ? required[key].some(code=>permissions.includes(code))
    : required[key].every(code=>permissions.includes(code));
  const primary=groups.flatMap(group=>group.keys).filter(key=>key!=="history" && allowed(key));
  if(primary[0]==="seo"&&primary.includes("theme-content")){
    primary.splice(primary.indexOf("theme-content"),1);
    primary.unshift("theme-content");
  }
  if(allowed("content"))primary.push("content");
  if(primary.length||permissions.some(p=>["users.read","roles.read","settings.write"].includes(p)))primary.push("history");
  return primary;
}

export function adminReturnPath(target:unknown){
  if(typeof target!=="string"||target.length>2048)return "/admin";
  const [path,query]=target.split("?",2);
  if(path!=="/admin"&&!Object.keys(adminNavigation).some(key=>key!=="dashboard"&&path==="/admin/"+key))return "/admin";
  const safe=new URLSearchParams();
  for(const [key,value] of new URLSearchParams(query)){
    if(["area","entry","category","status","low_stock","out_of_stock","payment_status","page","order","state"].includes(key))safe.set(key,value);
  }
  return safe.size?path+"?"+safe:path;
}
