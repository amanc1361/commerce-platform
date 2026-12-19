import fs from 'node:fs';
import path from 'node:path';
import {deflateRawSync} from 'node:zlib';
import {createHash} from 'node:crypto';
function crc32(data){let crc=0xffffffff;for(const byte of data){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}return (crc^0xffffffff)>>>0}
const files=['package.json','package-lock.json','next.config.ts','tsconfig.json','next-env.d.ts','proxy.ts','Dockerfile','.dockerignore','.env.example','.gitignore','.npmrc','.nvmrc','README.md','START-HERE.html','START-HERE.fa.md','AI-DESIGNER-PROMPT.fa.md','NEW-PROJECT-PROMPT.fa.md','CONTENT-MANAGEMENT.fa.md','AI-TEMPLATE-INTEGRATION.fa.md','AGENTS.md','HTML-TO-COMMERCE.fa.md','CONTINUE-PROJECT-PROMPT.fa.md','PROJECT-BRIEF.example.fa.md','apply-guides.py'];
const directories=['app','components','src','lib','theme','public','scripts','vendor'];
export function sourceFiles(root){
 const entries=[];
 function visit(relative){
  const absolute=path.join(root,relative),stat=fs.lstatSync(absolute);
  if(stat.isSymbolicLink())throw Error('Symbolic links are not allowed in source delivery: '+relative);
  if(stat.isDirectory()){for(const name of fs.readdirSync(absolute).sort()){
   if(name==='node_modules'||name==='.git'||name==='.next'||name==='dist'||(name.startsWith('.env')&&name!=='.env.example')||name.endsWith('.tsbuildinfo'))continue;
   visit(relative+'/'+name);
  }}else if(stat.isFile()){
   if(!relative.endsWith('.env.example')&&/\.(pem|key|p12|pfx)$/i.test(relative))throw Error('Private key file is not allowed: '+relative);
   entries.push([relative,fs.readFileSync(absolute)]);
  }
 }
 for(const name of [...files,...directories])if(fs.existsSync(path.join(root,name)))visit(name);
 const seen=new Set(entries.map(([name])=>name));
 const theme=path.join(root,'theme');
 if(fs.existsSync(theme))for(const name of fs.readdirSync(theme).filter(name=>/^attached-[a-z0-9-]+[.]sources[.]json$/.test(name))){
  const metadata=JSON.parse(fs.readFileSync(path.join(theme,name),'utf8'));
  if(metadata.version!==1||!Array.isArray(metadata.files)||metadata.files.length>250)throw Error('Invalid attached source inventory');
  for(const file of metadata.files){
   if(typeof file!=='string'||file.includes('\\')||path.isAbsolute(file)||file.split('/').some(part=>!part||part==='.'||part==='..'||['.git','.commerce','node_modules','.next','vendor','dist'].includes(part)||part.startsWith('.env')))throw Error('Invalid attached source path');
   let current=root;for(const part of file.split('/')){current=path.join(current,part);if(fs.lstatSync(current).isSymbolicLink())throw Error('Attached source link is not allowed: '+file)}
   if(!fs.statSync(current).isFile())throw Error('Attached source is missing: '+file);
   if(!seen.has(file)){visit(file);seen.add(file)}
  }
 }

 return entries;
}
// Ignore only the generated report itself and Next's generated declaration.
// Everything else shipped (including SDK archives, CSS and mappings) is pinned.
export function sourceFingerprint(entries){
 const hash=createHash('sha256');
 for(const [name,bytes] of [...entries].sort(([a],[b])=>a<b?-1:a>b?1:0)){
  if(name==='theme/reviews/attachment-delivery.json'||name==='next-env.d.ts')continue;
  hash.update(name);hash.update('\0');hash.update(String(bytes.length));hash.update('\0');hash.update(bytes);hash.update('\0');
 }
 return hash.digest('hex');
}
export function sourceZip(root,output,expectedFingerprint){
 const chunks=[],central=[];let offset=0;
 const entries=sourceFiles(root);
 if(expectedFingerprint&&sourceFingerprint(entries)!==expectedFingerprint)throw Error('سورس هنگام ساخت آرشیو تغییر کرد؛ خروجی تحویل ساخته نشد.');
 for(const [name,raw]of entries){
  const filename=Buffer.from(name),compressed=deflateRawSync(raw),crc=crc32(raw);
  const header=Buffer.alloc(30);header.writeUInt32LE(0x04034b50);header.writeUInt16LE(20,4);header.writeUInt16LE(0x800,6);header.writeUInt16LE(8,8);header.writeUInt16LE(33,12);header.writeUInt32LE(crc,14);header.writeUInt32LE(compressed.length,18);header.writeUInt32LE(raw.length,22);header.writeUInt16LE(filename.length,26);
  chunks.push(header,filename,compressed);
  const entry=Buffer.alloc(46);entry.writeUInt32LE(0x02014b50);entry.writeUInt16LE(20,4);entry.writeUInt16LE(20,6);entry.writeUInt16LE(0x800,8);entry.writeUInt16LE(8,10);entry.writeUInt16LE(33,14);entry.writeUInt32LE(crc,16);entry.writeUInt32LE(compressed.length,20);entry.writeUInt32LE(raw.length,24);entry.writeUInt16LE(filename.length,28);entry.writeUInt32LE(offset,42);central.push(entry,filename);offset+=header.length+filename.length+compressed.length;
 }
 const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);
 fs.mkdirSync(path.dirname(output),{recursive:true});
 fs.writeFileSync(output+'.pending',Buffer.concat([...chunks,directory,end]),{mode:0o600});fs.renameSync(output+'.pending',output);
 return entries.map(([name])=>name);
}

// A successful build can still contain links to a developer's machine.
// An installable image must carry every standalone dependency within its output.
export function checkStandalone(root){
 const base=fs.realpathSync(path.join(root,'.next','standalone'));
 const seen=new Set();
 function visit(file){
  let real;
  try{real=fs.realpathSync(file)}catch{throw Error('وابستگی خروجی پیدا نشد: '+path.relative(base,file))}
  const relative=path.relative(base,real);
  if(relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))
   throw Error('خروجی مستقل به مسیر بیرونی وابسته است: '+path.relative(base,file)+'. وابستگی‌ها را در همین پروژه نصب و دوباره build کنید.');
  if(seen.has(real))return;
  seen.add(real);
  if(fs.statSync(real).isDirectory())for(const name of fs.readdirSync(real))visit(path.join(real,name));
 }
 visit(base);
 for(const name of ['server.js','node_modules/next/package.json'])
  if(!fs.existsSync(path.join(base,name)))throw Error('خروجی مستقل ناقص است: '+name);
}
