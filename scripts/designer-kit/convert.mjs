if(process.argv.includes("--keep-runtime")){
 process.argv=process.argv.filter(flag=>flag!=="--keep-runtime");
 await import("./attach.mjs");
}else{
const {convert}=await import("./conversion.mjs");
const [file,id,label,kind="home",...flags]=process.argv.slice(2);
const mode=flags.includes("--apply"),preserve=flags.includes("--preserve-layout"),slider=preserve||flags.includes("--slider");
if(!file || !/^[a-z][a-z0-9-]{0,49}$/.test(id||"") || !label?.trim() ||
 (!["home","category","product","page"].includes(kind)&&!/^page:[A-Za-z0-9_-]{1,80}$/.test(kind)) || flags.some(f=>!["--apply","--slider","--preserve-layout"].includes(f)))
 throw Error('commerce:convert -- banner.jsx summer "بنر تابستان" home [--slider | --preserve-layout] [--apply]');
const result=convert({file,id,label,kind,slider,preserve,apply:mode});
console.table(result.fields);
if(!mode&&result.swiper)console.log("حرکت و تنظیمات پشتیبانی‌شدهٔ Swiper در خروجی حفظ می‌شوند.");
else if(!mode&&result.slideCount)console.log(result.slideCount,"اسلاید شناسایی شد. برای استفاده از اسلایدر استاندارد به جای سبک اصلی، --slider را انتخاب کنید.");
if(!mode&&result.canPreserve)console.log("با --preserve-layout تعداد و ترتیب موارد را با حفظ ساختار و سبک اصلی مدیریت کنید.");
if(mode)console.log("بخش به نسخه محلی افزوده شد.",result.files[0]);
else console.log("فقط پیش‌نمایش. برای افزودن بخش به انتهای صفحه، گزینه --apply را اضافه کنید.");

}
