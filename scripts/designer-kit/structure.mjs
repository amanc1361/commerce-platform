import fs from 'node:fs';
import path from 'node:path';
import {compileContentTree} from '@commerce/next-storefront/content-tree-schema';
import {validateManifest,validateDocument} from '@commerce/next-storefront/theme-tools';
import {pageTarget} from './page-target.mjs';
import {writeSource} from './write-source.mjs';

const args=process.argv.slice(2),apply=args.includes('--apply');
if(args.length!==(apply?2:1)||args[0]==='--apply')throw Error('commerce:structure -- PLAN.json [--apply]');
const root=fs.realpathSync(process.cwd());
function local(name,existing=true){
 if(typeof name!=='string'||path.isAbsolute(name)||name.includes('\\')||name.split(/[\\/]/).some(part=>!part||part==='.'||part==='..'||part.startsWith('.env')||['node_modules','.git','.commerce','vendor'].includes(part)))throw Error('Invalid project source path');
 let current=root;for(const part of name.split('/')){current=path.join(current,part);if(fs.existsSync(current)&&fs.lstatSync(current).isSymbolicLink())throw Error('Symlink source path');}
 if(existing&&!fs.statSync(current).isFile())throw Error('Source file is missing');return current;
}
const snapshots=new Map();
const read=name=>{const text=fs.readFileSync(local(name),'utf8');if(!snapshots.has(name))snapshots.set(name,text);return text;},parse=name=>JSON.parse(read(name));
const plan=parse(args[0]);
if(!plan||Object.keys(plan).some(key=>!['id','label','entry','target','props','region','pathname'].includes(key))||!/^.+\.[jt]sx?$/.test(plan.entry))throw Error('Invalid structure plan');
local(plan.entry);
if(!fs.existsSync('theme/content-trees.json'))throw Error('This frontend needs the content-tree kit integration before applying a structure.');
const target=pageTarget(plan.target??'home'),manifest=parse('theme/manifest.json'),pages=parse(target.file),trees=parse('theme/content-trees.json');
const compiled=compileContentTree({...plan,kind:target.kind});
if(trees[plan.id]||manifest.sections.some(section=>compiled.sections.some(part=>part.type===section.type)))throw Error('Structure already exists. Preserve its IDs and merchant data when revising it.');
if(!pages[target.key]){
 if(target.kind!=='page')throw Error('Define the destination page document first');
 pages[target.key]={version:1,theme:manifest.id,theme_version:manifest.version,seo:{title:plan.label,description:'',...(plan.region?{noindex:true}:{})},sections:[]};
}
const regions=parse('theme/shared-regions.json');
const pageRoutes=parse('theme/page-routes.json');
if(plan.pathname!==undefined&&(target.kind!=='page'||typeof plan.pathname!=='string'||!plan.pathname.startsWith('/')||plan.pathname.startsWith('//')||/[?#*\\]/.test(plan.pathname)||plan.pathname.includes('..')))throw Error('Invalid content page pathname');
if(target.kind==='page')pageRoutes[target.key]=plan.pathname??pageRoutes[target.key]??'/pages/'+encodeURIComponent(target.key);
if(plan.region){
 if(target.kind!=='page'||!['header','footer'].includes(plan.region.slot)||Object.keys(plan.region).some(key=>!['slot','paths'].includes(key))||!Array.isArray(plan.region.paths)||!plan.region.paths.length||plan.region.paths.some(value=>typeof value!=='string'||!value.startsWith('/')||value.startsWith('//')||/[?#\\]/.test(value)||value.includes('..')||value.replace(/\/\*\*$/,'').includes('*')))throw Error('Shared region needs a page target, a header/footer slot and explicit path patterns');
 if(pages[target.key].sections.length||regions.some(region=>region.key===target.key&&region.theme===manifest.id))throw Error('Shared region already exists; preserve its document and mappings');
 pages[target.key].seo.noindex=true;
 regions.push({key:target.key,label:plan.label,slot:plan.region.slot,theme:manifest.id,marker:plan.id,paths:plan.region.paths});
}
const registry=read('theme/imported.ts'),marker='// commerce:sections';
if(!registry.includes(marker)||!read('theme/index.tsx').includes('contentOnlySections'))throw Error('Theme registry does not consume contentOnlySections');
for(const part of compiled.sections){
 manifest.sections.push({type:part.type,label:part.label,kinds:[target.kind],fields:part.fields,...(part.data?{data:part.data}:{})});
 pages[target.key].sections.push({id:part.id,type:part.type,settings:part.settings});
}
validateManifest(manifest);validateDocument(pages[target.key],target.kind,manifest);
trees[plan.id]=compiled;
let entry=path.relative('theme',plan.entry).split(path.sep).join('/').replace(/\.[jt]sx?$/,'');if(!entry.startsWith('.'))entry='./'+entry;
const symbol='Structured_'+plan.id.replaceAll('-','_'),adapter='theme/structured-'+plan.id+'.tsx';
if(fs.existsSync(local(adapter,false)))throw Error('Adapter file already exists; preserve the previous implementation');
const code=`import Original from ${JSON.stringify(entry)};
import type {ComponentProps} from 'react';
import type {SectionComponent} from '@commerce/storefront-contract';
import {readContentTree,type CompiledContentTree} from '@commerce/next-storefront/content-tree';
import trees from './content-trees.json';
export const ${symbol}:SectionComponent=({context})=>{
 if(!context.document)throw Error('Structured content needs the current document');
 const props=readContentTree<ComponentProps<typeof Original>>(trees[${JSON.stringify(plan.id)}] as unknown as CompiledContentTree,context.document,context);
 return <Original {...props}/>;
};
`;
const registryEntries=compiled.sections.map((part,index)=>JSON.stringify(part.type)+': '+(index?'()=>null':symbol)+',').join('\n');
const changes=new Map([
 ['theme/manifest.json',JSON.stringify(manifest,null,2)+'\n'],[target.file,JSON.stringify(pages,null,2)+'\n'],
 ['theme/content-trees.json',JSON.stringify(trees,null,2)+'\n'],[adapter,code],
 ['theme/shared-regions.json',JSON.stringify(regions,null,2)+'\n'],
 ['theme/page-routes.json',JSON.stringify(pageRoutes,null,2)+'\n'],
 ['theme/imported.ts',`import {${symbol}} from './structured-${plan.id}';\n`+registry.replace(marker,registryEntries+'\n'+marker)],
]);
console.log(JSON.stringify({mode:apply?'apply':'plan',id:plan.id,scope:plan.target??'home',sections:compiled.sections.map(({id,label,fields})=>({id,label,fields:fields.length})),files:[...changes.keys()],next:'Render props in the original component and put contentTreeAttributes on its editable elements.'},null,2));
if(apply){
 const before=new Map([...changes].map(([file])=>[file,fs.existsSync(local(file,false))?(snapshots.get(file)??read(file)):null])),written=[];
 try{
  for(const [file,text]of changes){const full=local(file,false),old=before.get(file);
   if(old===null){fs.writeFileSync(full,text,{flag:'wx'});}else{if(read(file)!==old)throw Error('Concurrent source edit');writeSource(full,text);}
   written.push(file);
  }
 }catch(error){
  for(const file of written.reverse())if(read(file)===changes.get(file)){const old=before.get(file);if(old===null)fs.unlinkSync(local(file));else writeSource(local(file),old);}
  throw error;
 }
}
