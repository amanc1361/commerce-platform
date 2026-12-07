import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(Number(process.versions.node.split('.')[0])<24)throw Error('Node.js 24 یا جدیدتر نصب کنید.');
const args=process.argv.slice(2);
if(args.length&&!(args.length===2&&args[0]==='--api'))throw Error('Usage: npm run commerce:setup -- [--api http://localhost:8088/api/v1]');
const env=path.join(root,'.env.local');
if(fs.existsSync(env)&&args.length)throw Error('فایل .env.local وجود دارد؛ برای حفظ تنظیمات آن، نشانی API را داخل همان فایل ویرایش کنید.');
if(!fs.existsSync(env)){
 let content=fs.readFileSync(path.join(root,'.env.example'),'utf8');
 if(args.length){const api=new URL(args[1]);if(!['http:','https:'].includes(api.protocol)||api.username||api.password||api.search||api.hash||!/\/api\/v1\/?$/.test(api.pathname))throw Error('نشانی API باید بدون رمز و به /api/v1 ختم شود.');
 content=content.replace(/^INTERNAL_API_URL=.*$/m,'INTERNAL_API_URL='+api.href.replace(/\/$/,'')).replace(/^ADMIN_ORIGIN=.*$/m,'ADMIN_ORIGIN='+api.origin);}
 fs.writeFileSync(env,content,{mode:0o600,flag:'wx'});
}
const npm=process.platform==='win32'?'npm.cmd':'npm';
const result=spawnSync(npm,['ci'],{cwd:root,stdio:'inherit',shell:process.platform==='win32'});
if(result.error||result.status!==0)throw Error('نصب وابستگی‌ها انجام نشد؛ دسترسی اینترنت و Node.js را بررسی کنید.');
console.log('\nآماده است. اجرا: npm run dev\nفروشگاه: http://localhost:3000\nراهنما: START-HERE.fa.md\nنشانی API: .env.local\n');
