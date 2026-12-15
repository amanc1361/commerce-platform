import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {landingSliderDefinition,isLandingSliderDefinition} from '@commerce/next-storefront/slider-definition';
import {validateManifest,validateDocument} from '@commerce/next-storefront/theme-tools';
import {pageTarget} from './page-target.mjs';
import {writeSource} from './write-source.mjs';
const [scope='home',id='home-slider',...flags]=process.argv.slice(2);
if(!/^[A-Za-z0-9_-]{1,80}$/.test(id)||flags.some(flag=>flag!=='--apply')||flags.length>1)throw Error('commerce:slider -- home home-slider [--apply]');
const target=pageTarget(scope);
if(!['home','page'].includes(target.kind))throw Error('اسلایدر لندینگ برای خانه و صفحات محتوایی است.');
const root=fs.realpathSync(process.cwd()),originals=new Map();
function read(file){let current=root;for(const part of file.split('/')){current=path.join(current,part);if(fs.lstatSync(current).isSymbolicLink())throw Error('فایل قالب نباید پیوند باشد.');}if(!fs.statSync(current).isFile())throw Error('فایل قالب معتبر نیست.');const text=fs.readFileSync(current,'utf8');originals.set(file,text);return text;}
const manifest=JSON.parse(read('theme/manifest.json')),pages=JSON.parse(read(target.file));
const registry=read('theme/imported.ts'),index=read('theme/index.tsx'),marker='// commerce:sections';
if(registry.split(marker).length!==2)throw Error('رجیستری استاندارد کیت پیدا نشد؛ اتصال دستی لازم است.');
const document=pages[target.key];
if(!document||document.sections.some(section=>section.id===id))throw Error('صفحه وجود ندارد یا شناسه بخش قبلاً استفاده شده است؛ محتوای موجود بازنویسی نشد.');
const existing=manifest.sections.find(section=>section.type===landingSliderDefinition.type);
if(existing&&!isLandingSliderDefinition(existing))throw Error('تعریف اسلایدر موجود متفاوت است؛ بدون مهاجرت بازنویسی نمی‌شود.');
if(!existing)manifest.sections.push(structuredClone(landingSliderDefinition));
function parse(file,text){const source=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);if(source.parseDiagnostics.length)throw Error('رجیستری قابل خواندن نیست؛ سورس تغییر نکرد.');return source;}
const registrySource=parse('theme/imported.ts',registry),indexSource=parse('theme/index.tsx',index);
const unwrap=node=>{while(node&&(ts.isAsExpression(node)||ts.isSatisfiesExpression(node)||ts.isParenthesizedExpression(node)))node=node.expression;return node;};
const object=registrySource.statements.filter(ts.isVariableStatement).flatMap(statement=>[...statement.declarationList.declarations]).find(item=>ts.isIdentifier(item.name)&&item.name.text==='importedSections')?.initializer;
const registryObject=unwrap(object);
if(!registryObject||!ts.isObjectLiteralExpression(registryObject)||registry.indexOf(marker)<registryObject.getStart(registrySource)||registry.indexOf(marker)>registryObject.end)throw Error('محل ثبت بخش‌های کیت مشخص نیست؛ اتصال دستی لازم است.');
const ownSlider=object=>{
 const entries=object.properties.filter(ts.isPropertyAssignment).filter(property=>!ts.isComputedPropertyName(property.name)&&property.name.text===landingSliderDefinition.type);
 if(entries.length>1)throw Error('اسلایدر در یک رجیستری بیش از یک بار ثبت شده است.');
 return entries.length===1;
};
let indexRegistered=false,usesImportedSections=false;
function visit(node){if(ts.isPropertyAssignment(node)&&!ts.isComputedPropertyName(node.name)&&node.name.text==='sections'){const value=unwrap(node.initializer);if(value&&ts.isObjectLiteralExpression(value)){if(ownSlider(value))indexRegistered=true;if(value.properties.some(property=>ts.isSpreadAssignment(property)&&ts.isIdentifier(property.expression)&&property.expression.text==='importedSections'))usesImportedSections=true;}}ts.forEachChild(node,visit);}
visit(indexSource);
if(!usesImportedSections)throw Error('رجیستری importedSections در sections قالب مصرف نمی‌شود؛ فایل‌ها تغییر نکردند.');
const registryRegistered=ownSlider(registryObject);
if(registryRegistered&&indexRegistered)throw Error('اسلایدر در دو رجیستری تعریف شده است؛ پیش از اتصال، مرجع اصلی را مشخص کنید.');
const identifiers=new Set();function names(node){if(ts.isIdentifier(node))identifiers.add(node.text);ts.forEachChild(node,names)}names(registrySource);
let symbol='CommerceLandingSlider',ordinal=1;while(identifiers.has(symbol))symbol='CommerceLandingSlider'+ordinal++;
const nextRegistry=registryRegistered||indexRegistered?registry:'import {EditableLandingSlider as '+symbol+'} from "@commerce/next-storefront/slider";\n'+registry.replace(marker,'"landing-slider":'+symbol+',\n  '+marker);
document.sections.push({id,type:'landing-slider',settings:{title:'اسلایدر اصلی',slides:JSON.stringify([1,2,3].map(number=>({id:'slide-'+number,image:'',mobile_image:'',alt:'',title:'',text:'',href:'',label:''})))}});
validateManifest(manifest);validateDocument(document,target.kind,manifest);
const changes=[['theme/manifest.json',JSON.stringify(manifest,null,2)+'\n'],[target.file,JSON.stringify(pages,null,2)+'\n'],['theme/imported.ts',nextRegistry]].filter(([file,text])=>originals.get(file)!==text);
console.log(JSON.stringify({mode:flags.includes('--apply')?'apply':'plan',scope,id,slides:3,files:changes.map(([file])=>file),unverified:['runtime','browser','publication']},null,2));
if(flags.includes('--apply')){
 for(const [file,text]of originals)if(fs.readFileSync(file,'utf8')!==text)throw Error('فایل‌ها هم‌زمان تغییر کردند. عملیات را دوباره بررسی کنید.');
 const written=[];
 try{for(const [file,text]of changes){if(fs.readFileSync(file,'utf8')!==originals.get(file))throw Error('ویرایش هم‌زمان شناسایی شد.');writeSource(file,text);written.push([file,text]);}}
 catch(error){const conflicts=[];for(const [file,text]of written.reverse()){try{if(fs.readFileSync(file,'utf8')!==text){conflicts.push(file);continue;}writeSource(file,originals.get(file));}catch{conflicts.push(file)}}if(conflicts.length)throw Error('ویرایش تازه حفظ شد؛ این فایل‌ها را بررسی کنید: '+conflicts.join('، '));throw error;}
 console.log('سه اسلاید خالی اضافه شد. عکس‌ها را از پنل یا استودیو انتخاب کنید. چیزی منتشر نشده است.');
}
