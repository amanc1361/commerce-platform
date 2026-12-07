import fs from 'node:fs';
import path from 'node:path';
import {deflateRawSync} from 'node:zlib';
function crc32(data){let crc=0xffffffff;for(const byte of data){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}return (crc^0xffffffff)>>>0}
const files=['package.json','package-lock.json','next.config.ts','tsconfig.json','next-env.d.ts','proxy.ts','Dockerfile','.dockerignore','.env.example','.gitignore','.npmrc','.nvmrc','README.md','START-HERE.html','START-HERE.fa.md','AI-DESIGNER-PROMPT.fa.md','AGENTS.md'];
const directories=['app','components','lib','theme','public','scripts','vendor'];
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
 return entries;
}
export function sourceZip(root,output){
 const chunks=[],central=[];let offset=0;
 const entries=sourceFiles(root);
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
