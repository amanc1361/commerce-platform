import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {sourceZip} from './archive.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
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
run('commerce:check');run('typecheck');run('build');
if(connection)run('commerce:connect');
const output=path.join(root,'dist',manifest.id+'-'+manifest.version+'-source.zip');
sourceZip(root,output);
console.log('\nسورس آماده تحویل: '+output+'\nاین فایل سورس است؛ در پنل نصب نمی‌شود.');
if(image){
 run('commerce:pack',['--','--build','--image',image,'--out','dist/theme-package.zip']);
 console.log('بسته قابل نصب در پنل: dist/theme-package.zip\nبسته ساخته شد؛ فعال‌سازی فقط از پنل انجام می‌شود.');
}else console.log('برای نصب، سورس را به مسئول استقرار بدهید یا با --image بسته نصبی بسازید. Docker و دسترسی انتشار رجیستری در آن مرحله لازم است.');
