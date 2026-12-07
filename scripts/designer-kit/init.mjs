import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2),options={};
while(args.length){const key=args.shift();if(!['--id','--name','--version'].includes(key)||!args.length)throw Error('Usage: npm run commerce:init -- --id my-shop --name "قالب من" [--version 1.1.0]');options[key.slice(2)]=args.shift();}
if(!Object.keys(options).length)throw Error('حداقل یکی از --id، --name یا --version را تعیین کنید.');
const file=path.join(root,'theme/manifest.json'),manifest=JSON.parse(fs.readFileSync(file,'utf8'));
const previous=manifest.id;
const id=options.id??manifest.id,version=options.version??manifest.version,label=options.name??manifest.label;
if(!/^[A-Za-z0-9_-]{1,80}$/.test(id)||['reference','classic'].includes(id))throw Error('شناسه قالب معتبر نیست.');
if(!/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version)||!label.trim()||[...label].length>120)throw Error('نام یا نسخه قالب معتبر نیست.');
const updates=new Map();
manifest.id=id;manifest.version=version;manifest.label=label;
updates.set(file,JSON.stringify(manifest,null,2)+'\n');
for(const name of ['pages.json','content-pages.json']){
 const file=path.join(root,'theme',name),pages=JSON.parse(fs.readFileSync(file,'utf8'));
 for(const document of Object.values(pages)){document.theme=id;document.theme_version=version;}
 updates.set(file,JSON.stringify(pages,null,2)+'\n');
}
const component=path.join(root,'theme/index.tsx'),source=fs.readFileSync(component,'utf8');
if(!source.includes('id:manifest.id'))throw Error('theme/index.tsx باید هویت را از manifest.id و manifest.label بخواند؛ ابتدا آن را هماهنگ کنید.');
const css=path.join(root,'theme/theme.css');
updates.set(css,fs.readFileSync(css,'utf8').split('.sf-theme-'+previous).join('.sf-theme-'+id));
for(const name of ['.env.example','.env.local']){
 const env=path.join(root,name);
 if(fs.existsSync(env))updates.set(env,fs.readFileSync(env,'utf8').replace(/^STOREFRONT_THEME=.*$/m,'STOREFRONT_THEME='+id));
}
for(const [file,content]of updates)fs.writeFileSync(file,content);
console.log('هویت قالب هماهنگ شد: '+id+'@'+version+' · '+label+'\nسرویس توسعه را دوباره اجرا کنید. محتوای پنل تغییر نکرد.');
