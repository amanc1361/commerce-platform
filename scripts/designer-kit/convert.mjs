import {convert} from "./conversion.mjs";
const [file,id,label,kind="home",mode,...extra]=process.argv.slice(2);
if(!file || !/^[a-z][a-z0-9-]{0,49}$/.test(id||"") || !label?.trim() ||
 (!["home","category","product","page"].includes(kind)&&!/^page:[A-Za-z0-9_-]{1,80}$/.test(kind)) || (mode && mode!=="--apply") || extra.length)
 throw Error('commerce:convert -- banner.jsx summer "بنر تابستان" home [--apply]');
const result=convert({file,id,label,kind,apply:!!mode});
console.table(result.fields);
if(mode)console.log("بخش به نسخه محلی افزوده شد.",result.files[0]);
else console.log("فقط پیش‌نمایش. برای افزودن بخش به انتهای صفحه، گزینه --apply را اضافه کنید.");
