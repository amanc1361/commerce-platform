import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {writeSource} from './write-source.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2),options={};
while(args.length){const key=args.shift();if(!['--id','--name','--version'].includes(key)||!args.length)throw Error('Usage: npm run commerce:init -- --id my-shop --name "قالب من" [--version 1.1.0]');options[key.slice(2)]=args.shift();}
if(!Object.keys(options).length)throw Error('حداقل یکی از --id، --name یا --version را تعیین کنید.');
const originals=new Map();
function read(file){
 const relative=path.relative(root,file);
 if(relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw Error('مسیر تنظیمات بیرون پروژه است.');
 let current=root;
 for(const part of relative.split(path.sep)){current=path.join(current,part);if(fs.lstatSync(current).isSymbolicLink())throw Error('فایل تنظیمات نباید پیوند باشد.');}
 if(!fs.statSync(file).isFile())throw Error('تنظیمات باید فایل معمولی باشد.');
 const text=fs.readFileSync(file,'utf8');originals.set(file,text);return text;
}
const file=path.join(root,'theme/manifest.json'),manifest=JSON.parse(read(file));
const previous=manifest.id;
if(typeof previous!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(previous))throw Error('شناسه فعلی قالب معتبر نیست؛ ابتدا manifest را اصلاح کنید.');
const id=options.id??manifest.id,version=options.version??manifest.version,label=options.name??manifest.label;
if(!/^[A-Za-z0-9_-]{1,80}$/.test(id)||['reference','classic'].includes(id))throw Error('شناسه قالب معتبر نیست.');
if(!/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version)||!label.trim()||[...label].length>120)throw Error('نام یا نسخه قالب معتبر نیست.');
const updates=new Map();
manifest.id=id;manifest.version=version;manifest.label=label;
updates.set(file,JSON.stringify(manifest,null,2)+'\n');
for(const name of ['pages.json','content-pages.json']){
 const file=path.join(root,'theme',name),pages=JSON.parse(read(file));
 for(const document of Object.values(pages)){document.theme=id;document.theme_version=version;}
 updates.set(file,JSON.stringify(pages,null,2)+'\n');
}
const component=path.join(root,'theme/index.tsx'),source=read(component);
if(!source.includes('id:manifest.id'))throw Error('theme/index.tsx باید هویت را از manifest.id و manifest.label بخواند؛ ابتدا آن را هماهنگ کنید.');
const css=path.join(root,'theme/theme.css');
updates.set(css,read(css).replace(new RegExp('\\.sf-theme-'+previous.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?![A-Za-z0-9_-])','g'),'.sf-theme-'+id));
for(const name of ['.env.example','.env.local']){
 const env=path.join(root,name);
 if(fs.existsSync(env)){
  const text=read(env),line='STOREFRONT_THEME='+id;
  updates.set(env,/^STOREFRONT_THEME=.*$/m.test(text)?text.replace(/^STOREFRONT_THEME=.*$/m,line):text+(text.endsWith('\n')?'':'\n')+line+'\n');
 }
}
// Preflight every input, including the registry that was only inspected.
for(const [file,before] of originals)if(fs.readFileSync(file,'utf8')!==before)throw Error('تنظیمات هم‌زمان تغییر کردند؛ عملیات متوقف شد.');
const written=[];
try{
 for(const [file,content]of updates){
  if(fs.readFileSync(file,'utf8')!==originals.get(file))throw Error('تنظیمات هم‌زمان تغییر کردند؛ عملیات متوقف شد.');
  writeSource(file,content);written.push([file,content]);
 }
}catch(error){
 const conflicts=[];
 for(const [file,content]of written.reverse()){
  if(fs.readFileSync(file,'utf8')!==content){conflicts.push(path.relative(root,file));continue;}
  writeSource(file,originals.get(file));
 }
 if(conflicts.length)throw Error('تغییر هم‌زمان حفظ شد؛ هماهنگی هویت این فایل‌ها را دستی بررسی کنید: '+conflicts.join('، '));
 throw error;
}
console.log('هویت قالب هماهنگ شد: '+id+'@'+version+' · '+label+'\nسرویس توسعه را دوباره اجرا کنید. محتوای پنل تغییر نکرد.');
