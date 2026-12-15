import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {writeSource} from './write-source.mjs';
const [id,flag,...extra]=process.argv.slice(2);
if(!/^[a-z][a-z0-9-]{0,49}$/.test(id??'')||flag&&flag!=='--apply'||extra.length)throw Error('commerce:detach -- ID [--apply]');
const root=fs.realpathSync(process.cwd()),file=path.join('.commerce','attachments',id,'rollback.json');
let backupPath=root;for(const segment of file.split(path.sep)){backupPath=path.join(backupPath,segment);if(fs.lstatSync(backupPath).isSymbolicLink())throw Error('سابقه نباید پیوند باشد.')}
const backup=JSON.parse(fs.readFileSync(file,'utf8'));
if(backup.id!==id||!Array.isArray(backup.files))throw Error('سابقه اتصال معتبر نیست.');
const hash=s=>createHash('sha256').update(s).digest('hex');
const blocked=[];
for(const item of backup.files){
 const full=path.resolve(root,item.file),relative=path.relative(root,full);
 if(!relative||relative.startsWith('..'+path.sep)||path.isAbsolute(relative)||relative.split(path.sep).some(name=>['.git','.commerce','node_modules','vendor'].includes(name)))throw Error('مسیر سابقه معتبر نیست.');
 let current=root;for(const part of relative.split(path.sep)){current=path.join(current,part);if(!fs.existsSync(current)||fs.lstatSync(current).isSymbolicLink())throw Error('فایل جابه‌جا شده یا پیوند است: '+item.file)}
 if(typeof item.after!=='string'||item.before!==null&&typeof item.before!=='string')throw Error('سابقه معتبر نیست.');
 if(hash(fs.readFileSync(full,'utf8'))!==item.after)blocked.push(item.file);
}
console.log(JSON.stringify({id,mode:flag==='--apply'?'restore':'plan',files:backup.files.map(item=>item.file),blocked},null,2));
if(blocked.length)throw Error('فایل‌ها پس از اتصال تغییر کرده‌اند؛ بازنویسی انجام نشد.');
if(flag==='--apply'){
 const completed=[];
 try{for(const item of [...backup.files].reverse()){
  const next=fs.readFileSync(item.file,'utf8');if(hash(next)!==item.after)throw Error('ویرایش هم‌زمان شناسایی شد: '+item.file);
  if(item.before===null)fs.unlinkSync(item.file);else writeSource(item.file,item.before);completed.push({file:item.file,next});
 }}catch(error){for(const item of completed.reverse()){const previous=backup.files.find(row=>row.file===item.file).before;const current=fs.existsSync(item.file)?fs.readFileSync(item.file,'utf8'):null;if(current!==previous)throw Error('ویرایش هم‌زمان حفظ شد؛ سابقه '+file+' را بررسی کنید.');if(fs.existsSync(item.file))writeSource(item.file,item.next);else fs.writeFileSync(item.file,item.next,{flag:'wx'})}throw error}
 fs.renameSync(file,file+'.restored-'+Date.now());
}
