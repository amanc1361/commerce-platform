import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {deliveryAttachmentReport,persistDeliveryAttachmentReport,assertSameAttachments} from './attachment-delivery.mjs';
import {sourceZip,checkStandalone} from './archive.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
process.chdir(root);
const args=process.argv.slice(2);
let image,connection=false;
while(args.length){const arg=args.shift();if(arg==='--connection')connection=true;else if(arg==='--image'&&args.length)image=args.shift();else throw Error('Usage: npm run commerce:deliver -- [--connection] [--image registry.example.com/org/shop:1.0.0]');}
const manifest=JSON.parse(fs.readFileSync(path.join(root,'theme/manifest.json'),'utf8'));
if(image){
 if(!image.endsWith(':'+manifest.version))throw Error('نسخه ایمیج باید با theme/manifest.json برابر باشد.');
 if(!fs.existsSync(path.join(root,'theme/preview.webp')))throw Error('پیش از ساخت بسته نصبی، تصویر واقعی قالب را در theme/preview.webp بگذارید.');
}
const npm=process.platform==='win32'?'npm.cmd':'npm';
function run(script,extra=[]){const result=spawnSync(npm,['run',script,...extra],{cwd:root,stdio:'inherit',shell:process.platform==='win32'});if(result.error||result.status!==0)throw Error('مرحله '+script+' موفق نبود؛ فایل تحویل ساخته نشد.');}
const review=deliveryAttachmentReport();
const reviewFile=persistDeliveryAttachmentReport(review);
console.log('گزارش اتصال سورس: '+reviewFile);
if(review.errors.length||review.blocking.length)throw Error('تعریف یا سورس اتصال ناقص است؛ گزارش اتصال را اصلاح کنید. فایل تحویل ساخته نشد.');
const observations=review.reports.reduce((sum,item)=>sum+item.findings.length,0);
if(observations)console.log(observations+' مورد قابل بررسی در گزارش ثبت شد. این موارد شامل داده‌های پویا و عملیات فروش هم هستند و خودکار به محتوای ثابت تبدیل نمی‌شوند.');
run('commerce:check');run('typecheck');run('build');
assertSameAttachments(review,deliveryAttachmentReport());
if(image)checkStandalone(root);
if(connection)run('commerce:connect');
const output=path.join(root,'dist',manifest.id+'-'+manifest.version+'-source.zip');
assertSameAttachments(review,deliveryAttachmentReport());
sourceZip(root,output,review.source_sha256);
console.log('\nسورس آماده تحویل: '+output+'\nاین فایل سورس است؛ در پنل نصب نمی‌شود.');
if(image){
 assertSameAttachments(review,deliveryAttachmentReport());
 run('commerce:pack',['--','--build','--image',image,'--out','dist/theme-package.zip']);
 console.log('بسته قابل نصب در پنل: dist/theme-package.zip\nبسته ساخته شد؛ فعال‌سازی فقط از پنل انجام می‌شود.');
}else console.log('برای نصب، سورس را به مسئول استقرار بدهید یا با --image بسته نصبی بسازید. Docker و دسترسی انتشار رجیستری در آن مرحله لازم است.');
