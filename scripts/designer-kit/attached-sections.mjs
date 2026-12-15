import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

// Read attachment fingerprints, never import or evaluate a project's source.
export function attachedRevision(type){
 if(!/^[a-z][a-z0-9-]{0,49}$/.test(type))throw Error('شناسهٔ بخش پویا معتبر نیست.');
 const root=fs.realpathSync(process.cwd()),inventory='theme/attached-'+type+'.sources.json',adapter='theme/attached-'+type+'.tsx';
 function file(relative){
  if(typeof relative!=='string'||path.isAbsolute(relative)||relative.includes('\\')||relative.split('/').some(part=>!part||part==='.'||part==='..'||['.git','.commerce','node_modules','.next','vendor'].includes(part)||part.startsWith('.env'))||/\.(?:pem|key|p12|pfx)$/i.test(relative))throw Error('مسیر سابقهٔ اتصال معتبر نیست.');
  let current=root;for(const part of relative.split('/')){current=path.join(current,part);if(fs.lstatSync(current).isSymbolicLink())throw Error('سورس متصل نباید پیوند باشد.');}
  const stat=fs.statSync(current);if(!stat.isFile()||stat.size>8*1048576)throw Error('فایل سورس قابل خواندن نیست یا بیش از ۸ مگابایت است.');
  return current;
 }
 const metadata=JSON.parse(fs.readFileSync(file(inventory),'utf8'));
 if(metadata.version!==1||!Array.isArray(metadata.files)||metadata.files.length>250)throw Error('فهرست سورس اتصال معتبر نیست.');
 const hash=createHash('sha256');let bytes=0;
 for(const name of [...new Set([inventory,adapter,...metadata.files])].sort()){
  const source=file(name),size=fs.statSync(source).size;bytes+=size;if(bytes>32*1048576)throw Error('حجم وابستگی‌های این اتصال بیش از ۳۲ مگابایت است.');
  hash.update(name);hash.update('\0');hash.update(fs.readFileSync(source));hash.update('\0');
 }
 return hash.digest('hex');
}
export function attachedPreview(fields){
 return {tree:fields.map(field=>({tag:field.type==='image'?'img':'p',field:field.key,attrs:{},style:{},children:field.type==='image'?[]:[{text:field.key,before:'',after:''}],placeholder:field.label})),
 css:'body{padding:18px;background:#f3f8f6}body>*{display:block;min-height:32px;margin:6px 0;padding:6px;overflow-wrap:anywhere}img{max-width:100%;max-height:160px;object-fit:contain}'};
}
