import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {attachmentReport} from './attachment-report.mjs';
import {writeSource} from './write-source.mjs';
import {sourceFiles,sourceFingerprint} from './archive.mjs';

// No build, application code, network or deployment is invoked by this function.
export function deliveryAttachmentReport(){
 const manifest=JSON.parse(fs.readFileSync('theme/manifest.json','utf8'));
 const files=fs.readdirSync('theme').filter(name=>/^attached-[a-z0-9-]+[.]sources[.]json$/.test(name)).sort();
 const reports=[],errors=[];
 for(const name of fs.readdirSync('theme').filter(name=>/^attached-.*[.]tsx$/.test(name))){
  const type=name.slice('attached-'.length,-'.tsx'.length);
  if(!files.includes('attached-'+type+'.sources.json'))errors.push({type,reason:'آداپتور اتصال بدون فهرست سورس است؛ پوشش و تحویل وابستگی‌ها مشخص نیست.'});
 }
 for(const name of files){
  const type=name.slice('attached-'.length,-'.sources.json'.length);
  try{reports.push(attachmentReport(type))}catch(error){errors.push({type,reason:error.message})}
 }
 const pages=[];
 for(const file of ['theme/pages.json','theme/content-pages.json']){
  const text=fs.readFileSync(file,'utf8');pages.push({file,sha256:createHash('sha256').update(text).digest('hex')});
 }
 const blocking=reports.flatMap(report=>report.blocking.map(item=>({type:report.type,...item})));
 return {format:'commerce-attachment-delivery-v1',theme:manifest.id,version:manifest.version,source_sha256:sourceFingerprint(sourceFiles(process.cwd())),manifest_sha256:createHash('sha256').update(fs.readFileSync('theme/manifest.json')).digest('hex'),pages,reports,errors,blocking,
  scope:'delivery-source-fingerprint-and-attached-coverage',unverified:['runtime','SSR','browser','payment','three-independent-designs'],
  note:'Source references and build success do not establish full template manageability.'};
}
export function persistDeliveryAttachmentReport(report){
 const directory='theme/reviews';
 for(const name of ['theme',directory])if(fs.existsSync(name)&&fs.lstatSync(name).isSymbolicLink())throw Error('پوشهٔ گزارش نباید پیوند باشد.');
 fs.mkdirSync(directory,{recursive:true});
 const file=path.join(directory,'attachment-delivery.json'),content=JSON.stringify(report,null,2)+'\n';
 if(fs.existsSync(file))writeSource(file,content);else fs.writeFileSync(file,content,{flag:'wx'});
 return file;
}
export function assertSameAttachments(previous,next){
 if(JSON.stringify(previous)!==JSON.stringify(next))throw Error('سورس متصل یا سند صفحه هنگام آماده‌سازی تغییر کرد؛ گزارش و تحویل را دوباره انجام دهید.');
}
