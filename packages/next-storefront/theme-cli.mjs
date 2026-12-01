#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {deflateRawSync} from 'node:zlib';
import {spawnSync} from 'node:child_process';
import os from 'node:os';

const args=process.argv.slice(2),command=args.shift();
const options={};
while(args.length){const key=args.shift();if(key==='--build')options.build=true;else {if(!key?.startsWith('--')||!args.length)throw Error('Use --name value options');options[key.slice(2)]=args.shift()}}
const root=path.resolve(options.root||'.');
const imagePattern=/^[a-z0-9]+(?:[.-][a-z0-9]+)+(?::[0-9]{1,5})?\/(?:[a-z0-9]+(?:[._-][a-z0-9]+)*\/)*[a-z0-9]+(?:[._-][a-z0-9]+)*:[0-9]+\.[0-9]+\.[0-9]+$/;
const idPattern=/^[A-Za-z0-9_-]{1,80}$/;
function manifest(){
 const value=JSON.parse(fs.readFileSync(path.join(root,'theme/manifest.json'),'utf8'));
 if(!idPattern.test(value.id)||['reference','classic'].includes(value.id)||!/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(value.version)||!value.label?.trim()||value.contract_version!==1||!Array.isArray(value.sections)||value.sections.length>50)throw Error('Invalid theme manifest');
 const seen=new Set(),fieldTypes=['text','textarea','image','url','number','select','checkbox'];
 for(const section of value.sections){
  if(!idPattern.test(section.type)||seen.has(section.type)||!section.label||!Array.isArray(section.fields)||section.fields.length>30)throw Error('Invalid or duplicate section');seen.add(section.type);
  const fields=new Set();for(const field of section.fields){if(!idPattern.test(field.key)||fields.has(field.key)||!field.label||!fieldTypes.includes(field.type))throw Error('Invalid field');fields.add(field.key);if(field.type==='select'&&(!Array.isArray(field.options)||!field.options.length))throw Error('Select field needs options')}
 }
 return value;
}
function docker(args){const result=spawnSync('docker',args,{cwd:root,stdio:['inherit','pipe','inherit'],encoding:'utf8'});if(result.status!==0)throw Error('Docker operation failed');return result.stdout.trim()}
function crc32(data){let crc=0xffffffff;for(const byte of data){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}return (crc^0xffffffff)>>>0}
function zip(files){
 const chunks=[],central=[];let offset=0;
 for(const [name,raw] of files){const filename=Buffer.from(name),data=Buffer.from(raw),compressed=deflateRawSync(data),crc=crc32(data);
  const header=Buffer.alloc(30);header.writeUInt32LE(0x04034b50);header.writeUInt16LE(20,4);header.writeUInt16LE(8,8);header.writeUInt16LE(33,12);header.writeUInt32LE(crc,14);header.writeUInt32LE(compressed.length,18);header.writeUInt32LE(data.length,22);header.writeUInt16LE(filename.length,26);
  chunks.push(header,filename,compressed);
  const entry=Buffer.alloc(46);entry.writeUInt32LE(0x02014b50);entry.writeUInt16LE(20,4);entry.writeUInt16LE(20,6);entry.writeUInt16LE(8,10);entry.writeUInt16LE(33,14);entry.writeUInt32LE(crc,16);entry.writeUInt32LE(compressed.length,20);entry.writeUInt32LE(data.length,24);entry.writeUInt16LE(filename.length,28);entry.writeUInt32LE(offset,42);central.push(entry,filename);offset+=header.length+filename.length+compressed.length;
 }
 const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...chunks,directory,end]);
}
if(!['check','pack'].includes(command)){console.log('commerce-theme check [--root PATH]\ncommerce-theme pack --image registry.example.com/org/theme:1.0.0 --digest sha256:... --preview preview.webp [--out theme-package.zip]\nAdd --build to build/push the image and derive its digest. No tests are run.');process.exit(command?1:0)}
const m=manifest();
if(command==='check'){console.log(`Manifest ${m.id}@${m.version} is structurally compatible. Runtime component compatibility is checked by the importer.`);process.exit(0)}
const image=options.image;
if(!imagePattern.test(image||'')||!image.endsWith(':'+m.version))throw Error('Use a fully qualified image tagged with the manifest version');
let digest=options.digest;
if(options.build){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'commerce-theme-'));
 try{const meta=path.join(tmp,'metadata.json');docker(['buildx','build','--platform','linux/amd64','--push','--tag',image,'--metadata-file',meta,'.']);digest=JSON.parse(fs.readFileSync(meta,'utf8'))['containerimage.digest']}finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
if(!/^sha256:[a-f0-9]{64}$/.test(digest||''))throw Error('A published sha256 digest is required');
// Confirm registry availability; never ship an invented image coordinate.
docker(['buildx','imagetools','inspect',image+'@'+digest]);
const preview=fs.readFileSync(path.resolve(root,options.preview||'theme/preview.webp'));
if(preview.length>2*1024*1024||preview.length<12||preview.toString('ascii',0,4)!=='RIFF'||preview.toString('ascii',8,12)!=='WEBP')throw Error('Preview must be a WebP image up to 2 MiB');
const descriptor={format_version:1,id:m.id,label:m.label,version:m.version,contract_version:1,image,digest,platform:'linux/amd64',manifest_path:'/api/commerce/manifest'};
function appRoutes(directory,parts=[],found=new Set()){
 if(!fs.existsSync(directory))return found;
 for(const entry of fs.readdirSync(directory,{withFileTypes:true})){
  if(entry.isFile()&&/^page\.(tsx|ts|jsx|js)$/.test(entry.name))found.add('/'+parts.join('/'));
  if(entry.isDirectory()&&!entry.name.startsWith('@')&&!entry.name.startsWith('_')){
   const group=entry.name.startsWith('(')&&entry.name.endsWith(')');
   appRoutes(path.join(directory,entry.name),group?parts:[...parts,entry.name],found);
  }
 }
 return found;
}
const implementedRoutes=new Set([...appRoutes(path.join(root,'app')),...appRoutes(path.join(root,'src/app'))]);
const capabilitiesFile=path.join(root,'theme/capabilities.json');
if(fs.existsSync(capabilitiesFile)){
 const capabilities=JSON.parse(fs.readFileSync(capabilitiesFile,'utf8'));
 if(!capabilities||Array.isArray(capabilities)||typeof capabilities!=='object'||Object.keys(capabilities).length>30)throw Error('Invalid capabilities');
 for(const [key,route] of Object.entries(capabilities)){
  if(!/^[a-z][a-z0-9_-]{0,40}$/.test(key)||typeof route!=='string'||route.length>160||!route.startsWith('/')||route.startsWith('//')||/[.\\?\r\n]/.test(route))throw Error('Invalid page capability');
  if(!implementedRoutes.has(route))throw Error(`Page ${route} is not implemented`);
 }
 descriptor.capabilities=capabilities;
}
const readme=`${m.label} ${m.version}\n${image}@${digest}\nContract: commerce:v1\nImport requires a configured host worker and trusted image repository.\n`;
const output=path.resolve(root,options.out||'theme-package.zip');
const archive=zip([['commerce-theme.json',JSON.stringify(descriptor,null,2)],['manifest.json',JSON.stringify(m,null,2)],['preview.webp',preview],['README.md',readme]]);
if(archive.length>3*1024*1024)throw Error('Archive exceeds importer size limit');
const pending=output+'.pending';fs.writeFileSync(pending,archive,{mode:0o600});fs.renameSync(pending,output);console.log(output);
