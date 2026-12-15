export const adminNavigation = {
  seo: { label: "مرکز سئو", description: "بررسی صفحات و اصلاح گروهی سئو" },
  "theme-content": { label: "ویرایش فروشگاه", description: "تصاویر، متن و صفحات فروشگاه" },
  history: { label: "تاریخچه تغییرات", description: "تغییرات داخلی محصولات و سفارش‌ها" },
  dashboard: { label: "داشبورد", description: "نمای کلی فروشگاه" },
  customers: { label: "پرونده مشتریان", description: "جست‌وجوی مشتری و سابقه خرید" },
  orders: { label: "سفارش‌ها", description: "پیگیری و ارسال" },
  products: { label: "محصولات", description: "کاتالوگ و قیمت" },
  inventory: { label: "موجودی", description: "انبار و گردش کالا" },
  promotions: { label: "تخفیف‌ها و بسته‌ها", description: "بستهٔ پیشنهادی محصولات و کد تخفیف" },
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
  { label: "فروشگاه و بازاریابی", keys: ["theme-content", "promotions", "seo"] },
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

export const serviceAreas = {
  payment: "درگاه پرداخت", sms: "پیامک", torob: "ترب", basalam: "باسلام", mapping: "اتصال کد کالا",
};
export const productAreas = ["create","categories","brands","issues","aliases"] as const;
export type ProductArea = typeof productAreas[number];
export function productArea(value:unknown){
  return productAreas.find(key=>key===value);
}

type Task={section:AdminKey;label:string;query?:string;keywords?:string;write?:string};
const tasks:Task[]=[
  {section:"products",label:"محصول جدید",query:"area=create",keywords:"افزودن ثبت کالا ساخت",write:"catalog.write"},
  {section:"orders",label:"سفارش‌های در حال آماده‌سازی",query:"status=processing",keywords:"ارسال بسته"},
  {section:"inventory",label:"کالاهای کم‌موجودی",query:"low_stock=true",keywords:"انبار"},
  {section:"returns",label:"مرجوعی‌های در انتظار بررسی",query:"status=requested"},
  {section:"products",label:"دسته‌بندی‌ها",query:"area=categories",keywords:"گروه کالا ویژگی",write:"catalog.write"},
  {section:"products",label:"برندها",query:"area=brands",keywords:"سازنده",write:"catalog.write"},
  {section:"products",label:"کالاهای نیازمند رسیدگی",query:"area=issues",write:"catalog.write"},
  {section:"products",label:"مترادف‌های جست‌وجو",query:"area=aliases",write:"catalog.write"},
  {section:"content",label:"صفحات ثابت",query:"area=pages",keywords:"درباره ما قوانین"},
  {section:"content",label:"انتقال نشانی‌ها",query:"area=redirects",keywords:"ریدایرکت"},
  {section:"store",label:"لوگو و اینماد",query:"area=images",keywords:"نشان نماد اعتماد"},
  {section:"store",label:"روش‌های ارسال",query:"area=shipping",keywords:"پست هزینه حمل پیک"},
  ...Object.entries(serviceAreas).map(([key,label])=>({section:"settings" as const,label,query:"area="+key,
    keywords:({sms:"رمز ورود پیام کوتاه",mapping:"حسابداری شناسه",basalam:"با سلام"} as Record<string,string>)[key]})),
];
const normalize=(value:string)=>value.toLowerCase().replaceAll("ي","ی").replaceAll("ك","ک").replace(/[\s\u200c\u064b-\u065f]/g,"");
export function adminTasks(permissions:readonly string[],search:string){
  const sections=allowedSections(permissions);
  const items:Task[]=[...tasks,...sections.filter(key=>key!=="content").map(section=>({
    section,label:adminNavigation[section].label,keywords:adminNavigation[section].description+
      (section==="theme-content"?" طراحی عکس بنر قالب اسلایدر":section==="products"?" کالا ویرایش قیمت":section==="reviews"?" نظرات":"")
  }))];
  const words=search.trim().split(/\s+/).map(normalize);
  return items.filter(t=>sections.includes(t.section)&&(!t.write||permissions.includes(t.write))&&
    words.every(w=>normalize(t.label+" "+(t.keywords??"")+" "+adminNavigation[t.section].label).includes(w)))
    .sort((a,b)=>Number(normalize(b.label)===normalize(search))-Number(normalize(a.label)===normalize(search)))
    .map(t=>({...t,href:(t.section==="dashboard"?"/admin":"/admin/"+t.section)+(t.query?"?"+t.query:"")}));
}
