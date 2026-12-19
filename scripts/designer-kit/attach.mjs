import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import ts from 'typescript';
import postcss from 'postcss';
import {parseFragment} from 'parse5';
import {pageTarget} from './page-target.mjs';
import {writeSource} from './write-source.mjs';
import {encodeComponentSetting} from '@commerce/next-storefront/component-settings';
import {parseImageCandidates} from '@commerce/next-storefront/responsive-images';
import {validateDataMapping,protectedProp} from '@commerce/next-storefront/binding-policy';
import {validateManifest,validateDocument,safeURL} from '@commerce/next-storefront/theme-tools';

// Parse and rewrite source as data. Never import a selected component or its config.
const [entry,id,label,target='home',...flags]=process.argv.slice(2);
const apply=flags.includes('--apply'),propsIndex=flags.indexOf('--props');
if(!entry||!/^[a-z][a-z0-9-]{0,49}$/.test(id??'')||!label?.trim()||flags.some((f,i)=>f!=='--apply'&&f!=='--props'&&!(propsIndex>=0&&i===propsIndex+1)))throw Error('commerce:attach -- components/Hero.tsx summer "بخش تابستان" home [--props props.json] [--apply]');
const root=fs.realpathSync(process.cwd()),hash=s=>createHash('sha256').update(s).digest('hex');
const badNames=new Set(['node_modules','.git','.next','.commerce','vendor','dist','build']);
function local(file){
 const full=path.resolve(root,file),relative=path.relative(root,full);
 if(!relative||relative.startsWith('..'+path.sep)||path.isAbsolute(relative)||relative.split(path.sep).some(p=>badNames.has(p)||p.startsWith('.env')))throw Error('مسیر خارج از سورس مجاز است: '+file);
 let current=root;for(const segment of relative.split(path.sep)){current=path.join(current,segment);if(fs.lstatSync(current).isSymbolicLink())throw Error('پیوند فایل پشتیبانی نمی‌شود: '+relative)}
 if(!fs.statSync(full).isFile())throw Error('فایل معمولی لازم است: '+relative);
 return path.relative(root,full).replaceAll(path.sep,'/');
}
const pkg=JSON.parse(fs.readFileSync('package.json','utf8'));
const config=ts.readConfigFile('tsconfig.json',file=>fs.readFileSync(file,'utf8')).config??{};
const aliases=config.compilerOptions?.paths??{},base=config.compilerOptions?.baseUrl??'.';
const dependencies=new Set([...Object.keys(pkg.dependencies??{}),...Object.keys(pkg.devDependencies??{}),'react','react-dom','next']);
const modules=new Map(),cssFiles=new Map(),assets=new Set(),external=new Set(),findings=[];let bytes=0;
function resolve(from,spec){
 spec=spec.split(/[?#]/,1)[0];
 let candidates=[];
 if(spec.startsWith('.'))candidates=[path.resolve(path.dirname(path.resolve(root,from)),spec)];
 else for(const [alias,values]of Object.entries(aliases)){
  const [before,after='']=alias.split('*');
  if(alias.includes('*')?spec.startsWith(before)&&spec.endsWith(after):spec===alias){const rest=alias.includes('*')?spec.slice(before.length,spec.length-after.length):'';candidates=values.map(v=>path.resolve(root,base,v.replace('*',rest)));break}
 }
 if(!candidates.length&&spec.startsWith('@/'))candidates=[path.resolve(root,spec.slice(2))];
 if(!candidates.length){const name=spec.startsWith('@')?spec.split('/').slice(0,2).join('/'):spec.split('/')[0];external.add(spec);if(!spec.startsWith('node:')&&!dependencies.has(name))findings.push({file:from,reason:'وابستگی در package.json تعریف نشده است: '+spec});return}
 for(const name of candidates)for(const suffix of ['', '.tsx','.ts','.jsx','.js','.json','/index.tsx','/index.ts','/index.jsx','/index.js'])if(fs.existsSync(name+suffix)&&fs.statSync(name+suffix).isFile())return local(name+suffix);
 findings.push({file:from,reason:'وابستگی محلی پیدا نشد: '+spec});
}
function read(file){const text=fs.readFileSync(file,'utf8');bytes+=Buffer.byteLength(text);if(Buffer.byteLength(text)>1048576||bytes>8*1048576)throw Error('حجم سورس اتصال بیش از حد مجاز است. بخش‌ها را جدا متصل کنید.');return text}
function walk(file){
 if(modules.has(file)||cssFiles.has(file))return;
 if(modules.size+cssFiles.size>=120)throw Error('برای هر اتصال حداکثر ۱۲۰ فایل بررسی می‌شود.');
 if(file.endsWith('.css')){cssFiles.set(file,read(file));return}
 if(!/\.[jt]sx?$/.test(file))return;
 const text=read(file),source=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true,/\.tsx$/.test(file)?ts.ScriptKind.TSX:/\.(?:jsx|js)$/.test(file)?ts.ScriptKind.JSX:ts.ScriptKind.TS);
 if(source.parseDiagnostics.length)throw Error('سورس قابل خواندن نیست: '+file);
 if(text.includes('__ce_')||/from\s*["']@commerce\/next-storefront\/attached["']/.test(text))throw Error('این فایل قبلاً متصل شده یا نام رزروشده دارد: '+file);
 const mod={file,text,source,imports:[],exports:[],components:new Map(),arrays:new Map(),arrayDeclarations:new Map(),edits:[],changed:false};modules.set(file,mod);
 for(const node of source.statements){
  if(ts.isImportDeclaration(node)&&ts.isStringLiteral(node.moduleSpecifier)){
   const dependency=resolve(file,node.moduleSpecifier.text);mod.imports.push({node,file:dependency,spec:node.moduleSpecifier.text});if(dependency){assets.add(dependency);walk(dependency);}
  }
  if(ts.isExportDeclaration(node)){const dependency=node.moduleSpecifier&&ts.isStringLiteral(node.moduleSpecifier)?resolve(file,node.moduleSpecifier.text):undefined;mod.exports.push({node,file:dependency});if(dependency){assets.add(dependency);walk(dependency)}}
 }
 function dynamicImports(node){
  if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword&&node.arguments.length===1&&ts.isStringLiteral(node.arguments[0])){const dependency=resolve(file,node.arguments[0].text);if(dependency){assets.add(dependency);mod.imports.push({node,file:dependency,spec:node.arguments[0].text,dynamic:true});walk(dependency)}}
  ts.forEachChild(node,dynamicImports);
 }
 dynamicImports(source);
}
const entryFile=local(entry);walk(entryFile);
const manifestPath='theme/manifest.json',registryPath='theme/imported.ts',destination=pageTarget(target);
const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8')),pages=JSON.parse(fs.readFileSync(destination.file,'utf8'));
const registry=fs.readFileSync(registryPath,'utf8'),marker='// commerce:sections';
if(!registry.includes(marker)||!fs.readFileSync('theme/index.tsx','utf8').includes('...importedSections')||!pages[destination.key])throw Error('رجیستری یا صفحه مقصد سازگار نیست.');
if(manifest.sections.some(s=>s.type===id)||pages[destination.key].sections.some(s=>s.id===id)||fs.existsSync('theme/attached-'+id+'.tsx'))throw Error('شناسه از قبل وجود دارد. شناسه‌های محتوای تحویل‌شده را بازنویسی نکنید.');
function hasJSX(node){let found=false;function visit(n){if(ts.isJsxElement(n)||ts.isJsxSelfClosingElement(n)||ts.isJsxFragment(n))found=true;else ts.forEachChild(n,visit)}visit(node);return found}
function functionIn(node){
 if(ts.isArrowFunction(node)||ts.isFunctionExpression(node)||ts.isFunctionDeclaration(node))return node;
 if(ts.isCallExpression(node)&&/^(?:React\.)?(?:memo|forwardRef)$/.test(node.expression.getText()))return node.arguments.map(functionIn).find(Boolean);
}
function literal(node){
 if(ts.isParenthesizedExpression(node)||ts.isAsExpression(node)||ts.isSatisfiesExpression(node))return literal(node.expression);
 if(ts.isStringLiteralLike(node))return node.text;
 if(ts.isNumericLiteral(node))return Number(node.text);
 if(node.kind===ts.SyntaxKind.TrueKeyword)return true;if(node.kind===ts.SyntaxKind.FalseKeyword)return false;
}
const labels={title:'عنوان',name:'نام',heading:'عنوان',subtitle:'زیرعنوان',description:'توضیح',text:'متن',body:'متن',content:'محتوا',question:'پرسش',answer:'پاسخ',label:'متن دکمه',alt:'توضیح تصویر',image:'تصویر',src:'تصویر',href:'نشانی پیوند',url:'نشانی',poster:'پوستر',eyebrow:'روتیتر',caption:'زیرنویس'};
const contentKeys=/^(title|name|heading|subtitle|description|text|body|content|question|answer|label|alt|image|src|href|url|poster|eyebrow|caption)$/i;
const unsafeKeys=/^(product|variant|price|price_rial|sku|variant_id|product_id|inventory|on_hand|stock|quantity|cart|payment|amount|total|on[A-Z].*|handler|action)$/;
const fields=[],settings={},cssVariables={},fieldLabels=new Map();
function field(mod,node,type,title,initial,suffix=''){
 const key='f_'+hash(mod.file+':'+node.getStart()+':'+suffix).slice(0,16);
 if(fields.length>=30)throw Error('بیش از ۳۰ فیلد در یک بخش است. کامپوننت‌های مستقل را جدا متصل کنید.');
 const definition={key,label:title.slice(0,110),type,fallback:true};fields.push(definition);fieldLabels.set(key,mod.file+':'+(mod.source.getLineAndCharacterOfPosition(node.getStart()).line+1));
 if(typeof initial==='string'&&!initial.includes('{{')&&(!['image','url'].includes(type)||safeURL(initial)))settings[key]=initial;
 return definition;
}
for(const mod of modules.values()){
 function visit(node){
  let name,fn;
  if(ts.isFunctionDeclaration(node)&&(node.name&&/^[A-Z]/.test(node.name.text)||node.modifiers?.some(m=>m.kind===ts.SyntaxKind.DefaultKeyword))){name=node.name?.text??'Default';fn=node}
  if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&/^[A-Z]/.test(node.name.text)&&node.initializer){name=node.name.text;fn=functionIn(node.initializer)}
  if(ts.isExportAssignment(node)){name='Default';fn=functionIn(node.expression)}
  if(fn?.body&&hasJSX(fn.body))mod.components.set(fn,{name,fn,mod});
  if(ts.isClassDeclaration(node)&&node.heritageClauses?.some(c=>c.types.some(t=>/(?:^|\.)(?:PureComponent|Component)$/.test(t.expression.getText())))){
   for(const member of node.members)if(member.name?.getText()==='render'){
    const render=ts.isMethodDeclaration(member)?member:member.initializer&&functionIn(member.initializer);
    if(render?.body&&hasJSX(render.body)){if(node.members.some(member=>member.name?.getText()==='shouldComponentUpdate'))findings.push({file:mod.file,reason:'کلاس دارای shouldComponentUpdate اختصاصی است؛ به آداپتور بازبینی‌شده برای تغییر محتوا نیاز دارد.'});mod.components.set(render,{name:node.name?.text??'Default',fn:render,classRender:true,mod});}
   }
  }
  if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&node.initializer){
   let expression=node.initializer;if(ts.isCallExpression(expression)&&/^(?:React\.)?useMemo$/.test(expression.expression.getText())){const callback=expression.arguments[0];if(callback&&(ts.isArrowFunction(callback)||ts.isFunctionExpression(callback))){if(ts.isBlock(callback.body)){const returned=callback.body.statements.find(ts.isReturnStatement);if(returned?.expression)expression=returned.expression}else expression=callback.body}}while(ts.isAsExpression(expression)||ts.isSatisfiesExpression(expression)||ts.isParenthesizedExpression(expression))expression=expression.expression;
   if(ts.isArrayLiteralExpression(expression)&&expression.elements.length&&expression.elements.length<=50&&expression.elements.every(ts.isObjectLiteralExpression)){
    const rows=expression.elements.map((row,index)=>{const result={id:'row-'+(index+1)};let business=false;for(const property of row.properties){if(!ts.isPropertyAssignment(property)){business=true;continue;}if(ts.isComputedPropertyName(property.name)){business=true;continue;}const key=property.name.getText().replace(/^['"]|['"]$/g,'');if(unsafeKeys.test(key)||/^(product|variant|price|price_rial|sku|variant_id|product_id|inventory|on_hand|stock|quantity|cart|payment|amount|total)$/i.test(key))business=true;const value=literal(property.initializer);if(['id','key'].includes(key)&&typeof value==='string')result.id=value;else if(contentKeys.test(key)){if(typeof value==='string')result[key]=value;else business=true}}return {result,business}});
    const keys=[...new Set(rows.flatMap(r=>Object.keys(r.result)))].filter(key=>key!=='id');
    if(!rows.some(r=>r.business)&&keys.length&&keys.length<=12&&rows.every(r=>/^[A-Za-z0-9_-]{1,80}$/.test(r.result.id))&&new Set(rows.map(r=>r.result.id)).size===rows.length){
     const meta={mod,node,rows:rows.map(r=>r.result),keys};mod.arrayDeclarations.set(node,meta);if(ts.isSourceFile(node.parent.parent.parent))mod.arrays.set(node.name.text,meta);
    }
   }
  }
  ts.forEachChild(node,visit);
 }
 visit(mod.source);
}
function defaultComponent(mod){
 for(const statement of mod.source.statements){
  if(ts.isFunctionDeclaration(statement)&&statement.modifiers?.some(m=>m.kind===ts.SyntaxKind.DefaultKeyword))return [...mod.components.values()].find(c=>c.fn===statement);
  if(ts.isClassDeclaration(statement)&&statement.modifiers?.some(m=>m.kind===ts.SyntaxKind.DefaultKeyword))return [...mod.components.values()].find(c=>c.name===(statement.name?.text??'Default'));
  if(ts.isExportAssignment(statement)){if(ts.isIdentifier(statement.expression))return [...mod.components.values()].find(c=>c.name===statement.expression.text);return [...mod.components.values()].find(c=>c.name==='Default')}
 }
}
function exported(mod,name,arrays=false,seen=new Set()){
 if(!mod)return;const token=mod.file+':'+name+':'+arrays;if(seen.has(token))return;seen=new Set(seen);seen.add(token);
 if(arrays){if(mod.arrays.has(name))return mod.arrays.get(name);if(name==='default'){const statement=mod.source.statements.find(ts.isExportAssignment);if(statement&&ts.isIdentifier(statement.expression))return mod.arrays.get(statement.expression.text)}}
 else{const direct=name==='default'?defaultComponent(mod):[...mod.components.values()].find(c=>c.name===name);if(direct)return direct}
 for(const edge of mod.exports){
  const clause=edge.node.exportClause;
  if(clause&&ts.isNamedExports(clause)){const alias=clause.elements.find(e=>e.name.text===name);if(alias){const result=exported(edge.file?modules.get(edge.file):mod,alias.propertyName?.text??alias.name.text,arrays,seen);if(result)return result}}
  else if(!clause&&name!=='default'){const result=exported(modules.get(edge.file),name,arrays,seen);if(result)return result}
 }
}
const main=modules.get(entryFile),mainComponent=exported(main,'default');
if(!mainComponent)throw Error('فایل ورودی باید یک کامپوننت React با خروجی پیش‌فرض داشته باشد.');
// Content arrays and converted child components may be imported under aliases.
for(const mod of modules.values()){
 mod.arrayRefs=new Map(mod.arrays);mod.children=new Set([...mod.components.values()].map(c=>c.name));
 function lazy(node){if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&/^[A-Z]/.test(node.name.text)&&node.initializer&&ts.isCallExpression(node.initializer)&&/^(?:React\.)?(?:lazy|dynamic)$/.test(node.initializer.expression.getText())){let localImport=false;function visit(n){if(mod.imports.some(i=>i.dynamic&&i.node===n&&modules.get(i.file)?.components.size))localImport=true;ts.forEachChild(n,visit)}visit(node.initializer);if(localImport)mod.children.add(node.name.text)}ts.forEachChild(node,lazy)}lazy(mod.source);

 for(const imp of mod.imports){const dep=modules.get(imp.file);if(!dep)continue;
  const bindings=imp.node.importClause?.namedBindings;
  if(imp.node.importClause?.name){const name=imp.node.importClause.name.text;if(exported(dep,'default'))mod.children.add(name);const array=exported(dep,'default',true);if(array)mod.arrayRefs.set(name,array)}
  if(bindings&&ts.isNamedImports(bindings))for(const item of bindings.elements){const original=item.propertyName?.text??item.name.text;if(exported(dep,original))mod.children.add(item.name.text);const array=exported(dep,original,true);if(array)mod.arrayRefs.set(item.name.text,array)}
 }
}
function edit(mod,start,end,text){mod.edits.push({start,end,text});mod.changed=true}
function insert(mod,at,text){edit(mod,at,at,text)}
function scopeFor(mod,node){for(let parent=node.parent;parent;parent=parent.parent){const scope=mod.components.get(parent);if(scope)return scope}return undefined}
function jsxText(raw){const lines=raw.split(/\r\n|\n|\r/);let last=lines.length-1;while(last>=0&&!lines[last].trim())last--;return lines.map((line,i)=>{line=line.replace(/\t/g,' ');if(i)line=line.replace(/^ +/,'');if(i!==lines.length-1)line=line.replace(/ +$/,'');return line+(line&&i<last?' ':'')}).join('')}
function decodeText(raw){const fragment=parseFragment(raw);let text='';function visit(node){if(node.nodeName==='#text')text+=node.value;for(const child of node.childNodes??[])visit(child)}visit(fragment);return text}
function line(mod,node){return mod.file+':'+(mod.source.getLineAndCharacterOfPosition(node.getStart()).line+1)}
const listDefinitions=new Map();
function listField(meta){
 if(listDefinitions.has(meta))return listDefinitions.get(meta);
 const definition=field(meta.mod,meta.node,'list',meta.node.name.text+' · فهرست موارد');
 definition.item_fields=meta.keys.map(key=>({key,label:labels[key.toLowerCase()]??key,type:/^(image|src|poster)$/i.test(key)?'image':/^(href|url)$/i.test(key)?'url':/^(text|description|answer|body|content)$/i.test(key)?'textarea':'text'}));definition.max=50;
 for(const row of meta.rows)for(const child of definition.item_fields){row[child.key]??='';if(['image','url'].includes(child.type)&&!safeURL(row[child.key]))findings.push({file:meta.mod.file,reason:'نشانی فهرست باید مسیر /public یا HTTPS باشد: '+row[child.key]});if(row[child.key].includes('{{'))findings.push({file:meta.mod.file,reason:'متن دارای علامت اتصال باید پیش از تحویل بازبینی شود: '+child.key})}
 settings[definition.key]=JSON.stringify(meta.rows);listDefinitions.set(meta,definition);return definition;
}
// CSS stays in its original file. Variables replace URLs without flattening
// gradients, responsive rules, modules, animation or component class names.
for(const [file,text]of cssFiles){
 const ast=postcss.parse(text,{from:file});let changed=false;
 ast.walkAtRules('import',rule=>{const match=rule.params.match(/^(?:url\(\s*)?["']([^"']+)["']/);if(match&&match[1].startsWith('.')){const dependency=resolve(file,match[1]);if(dependency){assets.add(dependency);walk(dependency)}}});
 ast.walkDecls(/^background(?:-image)?$/i,decl=>{
  let ordinal=0;
  decl.value=decl.value.replace(/url\(\s*(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^()\s]+))\s*\)/g,(url,a,b,c)=>{
   const initial=a??b??c;if(initial.startsWith('data:')||initial.startsWith('var('))return url;
   if(!/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(initial)){const dependency=resolve(file,initial.startsWith('.')?initial:'./'+initial);if(dependency)assets.add(dependency)}
   const key='f_'+hash(file+':'+decl.source.start.line+':'+decl.source.start.column+':'+ordinal++).slice(0,16),variable='--commerce-'+id+'-'+key;
   if(fields.length>=30)throw Error('بیش از ۳۰ فیلد است؛ بخش‌های کوچک‌تر را جدا وصل کنید.');
   fields.push({key,label:'تصویر پس‌زمینه · '+path.basename(file),type:'image',fallback:true});fieldLabels.set(key,file+':'+decl.source.start.line);cssVariables[variable]=key;
   if(safeURL(initial))settings[key]=initial;
   changed=true;return 'var('+variable+','+url+')';
  });
 });
 if(changed)cssFiles.set(file,{original:text,next:ast.toString()});
}
function names(pattern){if(ts.isIdentifier(pattern))return [pattern.text];if(ts.isObjectBindingPattern(pattern)||ts.isArrayBindingPattern(pattern))return pattern.elements.flatMap(e=>ts.isBindingElement(e)?names(e.name):[]);return []}
function bindingAt(mod,name,node){
 for(let parent=node.parent;parent;parent=parent.parent){
  if(ts.isFunctionLike(parent))for(const parameter of parent.parameters??[])if(names(parameter.name).includes(name))return parameter;
  if(ts.isBlock(parent)||ts.isSourceFile(parent))for(const statement of parent.statements){
   if(ts.isVariableStatement(statement))for(const declaration of statement.declarationList.declarations)if(names(declaration.name).includes(name))return declaration;
   if((ts.isFunctionDeclaration(statement)||ts.isClassDeclaration(statement))&&statement.name?.text===name)return statement;
   if(ts.isImportDeclaration(statement)){
    const clause=statement.importClause;if(clause?.name?.text===name)return clause;
    if(clause?.namedBindings&&ts.isNamedImports(clause.namedBindings)){const specifier=clause.namedBindings.elements.find(e=>e.name.text===name);if(specifier)return specifier}
   }
  }
 }
}
function arrayFor(mod,node){
 const binding=bindingAt(mod,node.text,node);
 if(binding&&ts.isVariableDeclaration(binding))return mod.arrayDeclarations.get(binding);
 if(binding&&(ts.isImportSpecifier(binding)||ts.isImportClause(binding)))return mod.arrayRefs.get(node.text);
}
function isReference(node){
 for(let parent=node.parent;parent&&!ts.isStatement(parent);parent=parent.parent)if(ts.isJsxExpression(parent)&&parent.expression?.__ce_whole)return false;
 for(let parent=node.parent;parent&&!ts.isStatement(parent);parent=parent.parent)if(ts.isTypeNode(parent))return false;
 const parent=node.parent;
 if(ts.isPropertyAccessExpression(parent)&&parent.name===node)return false;
 if((ts.isVariableDeclaration(parent)||ts.isParameter(parent)||ts.isPropertyAssignment(parent)||ts.isBindingElement(parent))&&parent.name===node)return false;
 if(ts.isJsxAttribute(parent)||ts.isImportSpecifier(parent)||ts.isExportSpecifier(parent)||ts.isTypeReferenceNode(parent)||ts.isQualifiedName(parent))return false;
 if(ts.isJsxOpeningElement(parent)||ts.isJsxClosingElement(parent)||ts.isJsxSelfClosingElement(parent))return false;
 return true;
}
function businessExpression(expression){
 let found=false;function visit(node){
  if(ts.isIdentifier(node)&&['product','products','variant','variants','cart','payment','purchase','inventory'].includes(node.text)&&!(ts.isPropertyAccessExpression(node.parent)&&node.parent.name===node))found=true;
  if(ts.isPropertyAccessExpression(node)&&['price','price_rial','on_hand','reserved','available','availableUnits','purchasable','sku','variant_id','product_id'].includes(node.name.text))found=true;
  ts.forEachChild(node,visit);
 }visit(expression);return found;
}
function attributeExpression(attribute){return attribute.initializer&&(ts.isJsxExpression(attribute.initializer)?attribute.initializer.expression:attribute.initializer)}
for(const mod of modules.values()){
 for(const scope of mod.components.values()){
  const fn=scope.fn;
  if(fn.parameters.some(p=>p.dotDotDotToken)||fn.parameters.length>(scope.classRender?0:2)||fn.parameters.slice(1).some(p=>p.initializer)){
   findings.push({file:mod.file,reason:'ورودی نامتعارف کامپوننت نیازمند آداپتور صریح است: '+scope.name});continue;
  }
  let introduction;
  if(scope.classRender)introduction='const __ce_scope=__ce_from(this.props);';
  else{
   const parameter=fn.parameters[0];
   if(!parameter){insert(mod,fn.parameters.pos,'__ce_props={}');introduction='const __ce_scope=__ce_from(__ce_props);'}
   else if(ts.isIdentifier(parameter.name))introduction='const __ce_scope=__ce_from('+parameter.name.text+');';
   else if(ts.isObjectBindingPattern(parameter.name)){
    const pattern=parameter.name.getText(mod.source);edit(mod,parameter.name.getStart(),parameter.name.end,'__ce_props');introduction='const __ce_scope=__ce_from(__ce_props);const '+pattern+'=__ce_clean(__ce_props);';
   }else{findings.push({file:mod.file,reason:'ورودی آرایه‌ای کامپوننت قابل اتصال خودکار نیست: '+scope.name});continue}
  }
  if(ts.isBlock(fn.body)){
   let at=fn.body.getStart()+1;for(const statement of fn.body.statements){if(ts.isExpressionStatement(statement)&&ts.isStringLiteral(statement.expression))at=statement.end;else break}
   insert(mod,at,'\n'+introduction+'\n');
  }else{insert(mod,fn.body.getStart(),'{'+introduction+'return (');insert(mod,fn.body.end,');}');}
  scope.ready=true;
 }
 function visit(node){
  if(ts.isCallExpression(node)&&/^(?:React\.)?memo$/.test(node.expression.getText())&&node.arguments.length>1&&functionIn(node.arguments[0])){const comparison=node.arguments[1];insert(mod,comparison.getStart(),'__ce_compare(');insert(mod,comparison.end,')');}
  const scope=scopeFor(mod,node);
  if(scope?.ready){
   if(ts.isIdentifier(node)&&isReference(node)){
    const meta=arrayFor(mod,node);
    if(meta){
     const parent=node.parent;
     let root=node;while((ts.isPropertyAccessExpression(root.parent)||ts.isElementAccessExpression(root.parent))&&root.parent.expression===root)root=root.parent;
     const owner=root.parent,assignment=ts.isBinaryExpression(owner)&&owner.left===root&&owner.operatorToken.kind>=ts.SyntaxKind.FirstAssignment&&owner.operatorToken.kind<=ts.SyntaxKind.LastAssignment;
     const increments=expression=>(ts.isPrefixUnaryExpression(expression)||ts.isPostfixUnaryExpression(expression))&&[ts.SyntaxKind.PlusPlusToken,ts.SyntaxKind.MinusMinusToken].includes(expression.operator);
     const mutation=assignment||ts.isDeleteExpression(owner)||increments(owner)||ts.isPropertyAccessExpression(parent)&&['push','pop','splice','sort','reverse','shift','unshift','copyWithin','fill'].includes(parent.name.text)&&ts.isCallExpression(parent.parent);
     if(mutation){findings.push({file:mod.file,reason:'آرایهٔ محتوایی در سورس تغییر مستقیم می‌کند؛ پیش از اتصال، مسیر خواندن و ویرایش را جدا کنید: '+line(mod,node)});return}
     const escape=ts.isVariableDeclaration(owner)&&owner.initializer===root||ts.isCallExpression(owner)&&owner.arguments.includes(root)||ts.isNewExpression(owner)&&owner.arguments?.includes(root)||ts.isPropertyAssignment(owner)&&owner.initializer===root||ts.isShorthandPropertyAssignment(owner)||ts.isSpreadElement(owner);
     if(escape){findings.push({file:mod.file,reason:'آرایه یا خانهٔ آن به alias، شیء یا تابع دیگر منتقل می‌شود و تغییر غیرمستقیم آن اثبات‌پذیر نیست؛ برای این مسیر آداپتور صریح بسازید: '+line(mod,node)});return}
     if(ts.isPropertyAccessExpression(parent)&&ts.isCallExpression(parent.parent)&&['map','filter','flatMap','forEach','reduce','reduceRight','some','every','find','findIndex'].includes(parent.name.text)){
      const callback=parent.parent.arguments[0];
      if(callback&&!ts.isArrowFunction(callback)&&!ts.isFunctionExpression(callback)){findings.push({file:mod.file,reason:'callback نامعلوم روی آرایهٔ محتوایی نیازمند آداپتور صریح است: '+line(mod,node)});return}
     }
     const definition=listField(meta);edit(mod,node.getStart(),node.end,(ts.isShorthandPropertyAssignment(node.parent)?node.text+':':'')+'__ce_rows(__ce_scope,'+JSON.stringify(definition.key)+','+node.getText()+','+JSON.stringify(meta.keys)+','+JSON.stringify(definition)+','+JSON.stringify(destination.kind)+')')}
   }
   if(ts.isJsxText(node)&&node.text.trim()&&ts.isJsxElement(node.parent)){
    const tag=node.parent.openingElement.tagName.getText();
    if(/^(h[1-6]|p|span|small|strong|em|b|li|a|button|label|figcaption|summary)$/.test(tag)){
     const text=decodeText(jsxText(node.text)),definition=field(mod,node,tag==='p'?'textarea':'text',scope.name+' · '+text.slice(0,55),text);
     edit(mod,node.getStart(),node.end,'{__ce_value(__ce_scope,'+JSON.stringify(definition.key)+','+JSON.stringify(text)+')}');
     node.parent.__ce_field??=definition.key;
    }
   }
   if(ts.isJsxExpression(node)&&node.expression&&ts.isJsxElement(node.parent)){
    const attrs=node.parent.openingElement.attributes.properties;
    const annotation=attrs.find(a=>ts.isJsxAttribute(a)&&a.name.getText()==='data-commerce-editable');
    const binding=attrs.find(a=>ts.isJsxAttribute(a)&&a.name.getText()==='data-commerce-binding');
    if((annotation||binding)&&!ts.isStringLiteralLike(node.expression)){
     const caption=annotation&&attributeExpression(annotation),source=binding&&attributeExpression(binding);
     const definition=field(mod,node,'text',caption&&ts.isStringLiteralLike(caption)?caption.text:scope.name+' · متن پویا');
     if(source&&ts.isStringLiteralLike(source))settings[definition.key]='{{'+source.text+'}}';
     else if(businessExpression(node.expression))findings.push({file:mod.file,reason:'دادهٔ خرید باید به منبع واقعی متصل بماند؛ data-commerce-binding را مشخص کنید: '+line(mod,node)});
     node.expression.__ce_whole=true;edit(mod,node.expression.getStart(),node.expression.end,'__ce_value(__ce_scope,'+JSON.stringify(definition.key)+','+node.expression.getText()+')');node.parent.__ce_field??=definition.key;
    }
   }
   if(ts.isJsxExpression(node)&&node.expression&&ts.isStringLiteralLike(node.expression)&&ts.isJsxElement(node.parent)){
    const definition=field(mod,node,'text',scope.name+' · '+node.expression.text.slice(0,55),node.expression.text);
    node.expression.__ce_whole=true;edit(mod,node.expression.getStart(),node.expression.end,'__ce_value(__ce_scope,'+JSON.stringify(definition.key)+','+node.expression.getText()+')');node.parent.__ce_field??=definition.key;
   }
   if(ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node)){
    const tag=node.tagName.getText(),intrinsic=/^[a-z]/.test(tag),attributes=node.attributes.properties;
    if(attributes.some(p=>ts.isJsxAttribute(p)&&p.name.getText()==='data-commerce-field'))findings.push({file:mod.file,reason:'بخش دارای نشانگر ویرایش است؛ از اتصال دوبارهٔ آن جلوگیری شد: '+line(mod,node)});
    for(const attribute of attributes){
     if(ts.isJsxSpreadAttribute(attribute)&&intrinsic){edit(mod,attribute.expression.getStart(),attribute.expression.end,'__ce_clean('+attribute.expression.getText()+')');continue}
     if(!ts.isJsxAttribute(attribute))continue;
     const name=attribute.name.getText(),expression=attributeExpression(attribute);
     if(name==='dangerouslySetInnerHTML')findings.push({file:mod.file,reason:'HTML خام باید پیش از اتصال با آداپتور دارای پالایش محتوا جایگزین شود: '+line(mod,attribute)});
     const mediaTag=['img','video','audio','source'].includes(tag)||mod.imports.some(i=>i.spec==='next/image'&&i.node.importClause?.name?.text===tag);
     const linkTag=tag==='a'||mod.imports.some(i=>i.spec==='next/link'&&i.node.importClause?.name?.text===tag);
     const permitted=['alt','title','aria-label','placeholder'].includes(name)||(name==='src'||name==='poster')&&mediaTag||name==='href'&&linkTag;
     const annotation=attributes.find(a=>ts.isJsxAttribute(a)&&a.name.getText()==='data-commerce-editable');
     const binding=attributes.find(a=>ts.isJsxAttribute(a)&&a.name.getText()==='data-commerce-binding');
     const bindingValue=binding&&attributeExpression(binding);
     if(name==='srcSet'&&mediaTag&&expression&&ts.isStringLiteralLike(expression)){
      try{
       const entries=parseImageCandidates(expression.text);
       if(!entries.length)continue;
       const definition=field(mod,attribute,'list',scope.name+' · تصاویر اندازه‌های مختلف');definition.max=10;definition.item_fields=[{key:'image',label:'تصویر',type:'image',required:true},{key:'descriptor',label:'اندازه',type:'select',options:[...new Set(entries.map(row=>row.descriptor))]}];
       settings[definition.key]=JSON.stringify(entries.map((row,index)=>({id:'source-'+(index+1),image:row.url,descriptor:row.descriptor})));
       edit(mod,attribute.initializer.getStart(),attribute.initializer.end,'{__ce_srcset(__ce_scope,'+JSON.stringify(definition.key)+','+JSON.stringify(expression.text)+')}');node.__ce_field??=definition.key;
      }catch(error){findings.push({file:mod.file,reason:'تصاویر واکنش‌گرا نیازمند اصلاح یا آداپتور صریح هستند: '+error.message+' · '+line(mod,attribute)})}
     }
     if(name==='style'&&expression&&ts.isObjectLiteralExpression(expression))for(const property of expression.properties){
      if(!ts.isPropertyAssignment(property)||!['background','backgroundImage'].includes(property.name.getText().replace(/^['"]|['"]$/g,''))||!ts.isStringLiteralLike(property.initializer))continue;
      const mapping={};property.initializer.text.replace(/url\(\s*(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^()\s]+))\s*\)/g,(all,a,b,c)=>{const url=a??b??c;if(url.startsWith('data:')||Object.hasOwn(mapping,url))return all;const definition=field(mod,property,'image',scope.name+' · تصویر پس‌زمینه',url,String(Object.keys(mapping).length));mapping[url]=definition.key;node.__ce_field??=definition.key;return all});
      if(Object.keys(mapping).length)edit(mod,property.initializer.getStart(),property.initializer.end,'__ce_bg(__ce_scope,'+JSON.stringify(mapping)+','+JSON.stringify(property.initializer.text)+')');
     }
     if(permitted&&expression&&(ts.isStringLiteralLike(expression)||annotation||binding)){
      const type=['src','poster'].includes(name)?'image':name==='href'?'url':'text';
      const initial=ts.isStringLiteralLike(expression)?(ts.isJsxExpression(attribute.initializer)?expression.text:decodeText(expression.text)):undefined;
      if(!bindingValue&&!ts.isStringLiteralLike(expression)&&businessExpression(expression))findings.push({file:mod.file,reason:'تصویر یا ویژگیِ دادهٔ محصول نباید به محتوای ثابت تبدیل شود؛ منبع داده را صریح متصل کنید: '+line(mod,attribute)});
      const definition=field(mod,attribute,type,scope.name+' · '+(labels[name.toLowerCase()]??name),initial);
      if(bindingValue&&ts.isStringLiteralLike(bindingValue))settings[definition.key]='{{'+bindingValue.text+'}}';
      expression.__ce_whole=true;edit(mod,attribute.initializer.getStart(),attribute.initializer.end,'{'+(type==='image'||type==='url'?'__ce_url':'__ce_value')+'(__ce_scope,'+JSON.stringify(definition.key)+','+(ts.isStringLiteralLike(expression)?JSON.stringify(ts.isJsxExpression(attribute.initializer)?expression.text:decodeText(expression.text)):expression.getText())+')}');
      if(type==='image')node.__ce_field=definition.key;else node.__ce_field??=definition.key;
     }
    }
    if(mod.children.has(tag))insert(mod,node.attributes.end,' {...__ce_prop(__ce_scope)}');
   }
  }
  ts.forEachChild(node,visit);
  // Children have now assigned their text/list markers to the parent element.
  if(scope?.ready&&(ts.isJsxElement(node)||ts.isJsxSelfClosingElement(node))){
   const opening=ts.isJsxElement(node)?node.openingElement:node,tag=opening.tagName.getText();
   let fieldKey=opening.__ce_field??node.__ce_field;
   if(!fieldKey)for(let parent=node.parent;parent&&!mod.components.has(parent);parent=parent.parent){if(ts.isCallExpression(parent)&&ts.isPropertyAccessExpression(parent.expression)&&parent.expression.name.text==='map'&&ts.isIdentifier(parent.expression.expression)){const meta=arrayFor(mod,parent.expression.expression);if(meta){fieldKey=listField(meta).key;break}}}

   if(fieldKey)insert(mod,opening.attributes.end,' data-commerce-field='+JSON.stringify(fieldKey));
   if(/^[a-z]/.test(tag)&&Object.keys(cssVariables).length){
    const style=opening.attributes.properties.find(p=>ts.isJsxAttribute(p)&&p.name.getText()==='style');
    if(style){const expression=attributeExpression(style);if(expression)insert(mod,expression.getStart(),'__ce_style(__ce_scope,'+JSON.stringify(cssVariables)+',');if(expression)insert(mod,expression.end,')')}
    else insert(mod,opening.attributes.end,' style={__ce_style(__ce_scope,'+JSON.stringify(cssVariables)+')}');
   }
  }
 }
 visit(mod.source);
 if(mod.changed){
  let at=0;for(const statement of mod.source.statements){if(ts.isExpressionStatement(statement)&&ts.isStringLiteral(statement.expression))at=statement.end;else break}
  const helpers={contentCompare:'__ce_compare',contentBackground:'__ce_bg',contentSrcSet:'__ce_srcset',contentValue:'__ce_value',contentURL:'__ce_url',scopeFrom:'__ce_from',scopeProp:'__ce_prop',contentRows:'__ce_rows',contentStyle:'__ce_style',withoutScope:'__ce_clean'};
  const generated=mod.edits.map(edit=>edit.text).join('\n');
  insert(mod,at,'\nimport {'+Object.entries(helpers).filter(([,alias])=>generated.includes(alias)).map(([name,alias])=>name+' as '+alias).join(',')+'} from "@commerce/next-storefront/attached";\n');
 }
}
// Required props are supplied deliberately; route params, user/session objects
// and custom callbacks must never be guessed from marketing content.
let explicit={};if(propsIndex>=0){if(!flags[propsIndex+1]||flags[propsIndex+1].startsWith('--'))throw Error('--props به فایل JSON نیاز دارد.');explicit=JSON.parse(fs.readFileSync(local(flags[propsIndex+1]),'utf8'));if(!explicit||typeof explicit!=='object'||Array.isArray(explicit))throw Error('نگاشت props باید یک شیء JSON باشد.')}
const allowedContext=new Set(['store','product','category','categories','products','purchase','productDescription']);
const propValues={};
let mappedCount=0;
function managedProp(key,setting,depth=0){
 if(++mappedCount>80||depth>4)throw Error('نگاشت ورودی بیش از حد تو در تو یا بزرگ است.');
 if(!/^[A-Za-z_$][\w$]*$/.test(key)||key==='__commerce'||['__proto__','constructor','prototype'].includes(key))throw Error('نام prop معتبر نیست.');
 if(/^on[A-Z]/.test(key)||depth===0&&['key','ref'].includes(key))throw Error('رویداد، ref و key باید در کد طراحی مدیریت شوند: '+key);
 if(setting&&typeof setting==='object'&&Object.hasOwn(setting,'field')){
  if(protectedProp(key))throw Error('ورودی اصلی داده یا رویداد خرید به تنظیم محتوایی تبدیل نمی‌شود: '+key);
  if(Object.keys(setting).some(key=>!['field','default'].includes(key))||!Object.hasOwn(setting,'default'))throw Error('ورودی قابل مدیریت به field و default صریح نیاز دارد: '+key);
  const definition=structuredClone(setting.field),raw=encodeComponentSetting(definition,setting.default,destination.kind);
  if(fields.length>=30||fields.some(field=>field.key===definition.key))throw Error('کلید ورودی تکراری است یا سقف فیلدهای بخش پر شده است: '+definition.key);
  fields.push(definition);settings[definition.key]=raw;fieldLabels.set(definition.key,entryFile+' · prop '+key);
  return 'readComponentProp(section,context,'+JSON.stringify(definition)+','+JSON.stringify(destination.kind)+','+JSON.stringify(setting.default)+')';
 }
 if(setting&&typeof setting==='object'&&Object.keys(setting).length===1&&Object.hasOwn(setting,'object')){
  if(protectedProp(key)||!setting.object||typeof setting.object!=='object'||Array.isArray(setting.object)||Object.keys(setting.object).length>40)throw Error('ساختار ورودی مرکب معتبر نیست: '+key);
  return '{'+Object.entries(setting.object).map(([name,value])=>JSON.stringify(name)+':'+managedProp(name,value,depth+1)).join(',')+'}';
 }
 if(setting&&typeof setting==='object'&&allowedContext.has(setting.source)&&Object.keys(setting).every(key=>['source','map'].includes(key))){
  if(['product','products','store','category','categories','purchase','productDescription'].includes(key)&&setting.source!==key)throw Error('منبع ورودی اصلی با نام آن همخوانی ندارد: '+key);
  if(setting.map){
   if(!['products','product','store','category','categories'].includes(setting.source)||typeof setting.map!=='object'||Array.isArray(setting.map))throw Error('نگاشت فقط برای داده‌های فروشگاه و کاتالوگ است.');
   validateDataMapping(setting.source,setting.map);
   return 'attachedData(context,'+JSON.stringify(setting.source)+','+JSON.stringify(setting.map)+')';
  }
  return 'context.'+setting.source;
 }
 if(setting&&typeof setting==='object'&&Object.keys(setting).length===1&&Object.hasOwn(setting,'value')){
  if(protectedProp(key))throw Error('ورودی داده یا خرید باید به منبع واقعی متصل باشد: '+key);
  return JSON.stringify(setting.value);
 }
 throw Error('برای '+key+' از source، value ثابت، object یا field همراه default استفاده کنید.');
}
for(const [key,setting]of Object.entries(explicit))propValues[key]=managedProp(key,setting);

function requiredProps(component){
 if(component.classRender&&Object.keys(explicit).length)return [];
 if(component.classRender){findings.push({file:entryFile,reason:'برای کلاسِ ورودی، props را با --props به‌طور صریح مشخص کنید؛ یک کامپوننت تابعی کوچک به‌عنوان ورودی پیشنهاد می‌شود.'});return []}
 const parameter=component.fn.parameters[0];if(!parameter)return [];
 let type=parameter.type;
 if(type&&ts.isTypeReferenceNode(type)){
  const declaration=component.mod.source.statements.find(s=>(ts.isInterfaceDeclaration(s)||ts.isTypeAliasDeclaration(s))&&s.name.text===type.typeName.getText());type=ts.isInterfaceDeclaration(declaration??{})?declaration:declaration?.type;
 }
 const members=type&&(ts.isTypeLiteralNode(type)||ts.isInterfaceDeclaration(type))?type.members:undefined;
 if(members)return members.filter(m=>ts.isPropertySignature(m)&&!m.questionToken).map(m=>m.name.getText().replace(/^['"]|['"]$/g,''));
 if(ts.isObjectBindingPattern(parameter.name))return parameter.name.elements.filter(e=>!e.initializer&&!e.dotDotDotToken).map(e=>e.propertyName?.getText()??e.name.getText());
 if(parameter.initializer)return [];
 if(Object.keys(explicit).length)return [];
 findings.push({file:entryFile,reason:'ورودی تایپ‌شدهٔ خارجی یا props نامشخص است؛ نگاشت صریح --props لازم است.'});return [];
}
for(const key of requiredProps(mainComponent)){
 if(Object.hasOwn(propValues,key))continue;
 if(allowedContext.has(key))propValues[key]='context.'+key;
 else findings.push({file:entryFile,reason:'مقدار prop لازم مشخص نیست: '+key+'؛ با --props به منبع یا مقدار متصل کنید.'});
}
if(!fields.length)findings.push({file:entryFile,reason:'محتوای قابل مدیریت پیدا نشد. منطق پویا حفظ شده ولی لازم است فیلدهای محتوایی در کامپوننت نمایشی مشخص شوند.'});
const adapter='theme/attached-'+id+'.tsx',symbol='Attached_'+id.replaceAll('-','_');
let importPath=path.relative('theme',entryFile).replaceAll(path.sep,'/').replace(/\.[jt]sx?$/,'');if(!importPath.startsWith('.'))importPath='./'+importPath;
const component=(Object.values(propValues).some(value=>value.includes('readComponentProp('))?'import {readComponentProp} from \"@commerce/next-storefront/component-content\";\n':'')+'import Original from '+JSON.stringify(importPath)+';\nimport type {ComponentProps} from "react";\nimport type {SectionComponent} from "@commerce/storefront-contract";\nimport {attachedScope'+(Object.values(propValues).some(v=>v.includes('attachedData('))?',attachedData':'')+'} from "@commerce/next-storefront/attached";\nexport const '+symbol+':SectionComponent=({section,context})=>{const props={'+[...Object.entries(propValues).map(([key,v])=>JSON.stringify(key)+':'+v),'__commerce:attachedScope(section,context)'].join(',')+'};return <Original {...(props as ComponentProps<typeof Original>)}/>};\n';
const nextManifest=structuredClone(manifest),nextPages=structuredClone(pages);
nextManifest.sections.push({type:id,label:label.trim(),kinds:[destination.kind],fields,...Object.values(propValues).some(v=>v.includes('context.products')||v.includes('attachedData(context,"products"'))?{data:'products'}:{}});
nextPages[destination.key].sections.push({id,type:id,settings});
const changes=new Map();
for(const mod of modules.values())if(mod.changed){
 let text=mod.text;
 // Inserts at the same offset keep their original generation order.
 const edits=mod.edits.map((e,i)=>({...e,i})).sort((a,b)=>b.start-a.start||b.end-a.end||b.i-a.i);
 let boundary=Infinity;for(const e of edits){if(e.end>boundary)throw Error('ویرایش‌های هم‌پوشان در '+mod.file+'؛ سورس تغییر نکرد.');text=text.slice(0,e.start)+e.text+text.slice(e.end);boundary=e.start}
 changes.set(mod.file,text);
}
for(const [file,value]of cssFiles)if(typeof value!=='string')changes.set(file,value.next);
changes.set(adapter,component);
changes.set('theme/attached-'+id+'.sources.json',JSON.stringify({version:1,files:[...new Set([...modules.keys(),...cssFiles.keys(),...assets])]},null,2)+'\n');
changes.set(registryPath,'import {'+symbol+'} from "./attached-'+id+'";\n'+registry.replace(marker,JSON.stringify(id)+': '+symbol+',\n  '+marker));
changes.set(manifestPath,JSON.stringify(nextManifest,null,2)+'\n');changes.set(destination.file,JSON.stringify(nextPages,null,2)+'\n');
const unmanaged=[];
for(const mod of modules.values()){
 function visit(node){
  if(ts.isJsxExpression(node)&&node.expression&&ts.isJsxElement(node.parent)&&scopeFor(mod,node)&&!node.expression.__ce_whole&&!ts.isStringLiteralLike(node.expression)){
   let list=false;for(let parent=node.parent;parent&&!mod.components.has(parent);parent=parent.parent)if(ts.isCallExpression(parent)&&ts.isPropertyAccessExpression(parent.expression)&&parent.expression.name.text==='map'&&ts.isIdentifier(parent.expression.expression)&&arrayFor(mod,parent.expression.expression))list=true;
   if(!list&&!hasJSX(node.expression))unmanaged.push({file:mod.file,line:mod.source.getLineAndCharacterOfPosition(node.getStart()).line+1,kind:/(?:product|store|category|price|inventory|cart|payment|variant|purchase|reserved)/i.test(node.expression.getText())?'business-data-preserved':'dynamic-expression-preserved',hint:'منبع داده اصلی حفظ شده است؛ برای کنترل محتوایی از data-commerce-editable یا data-commerce-binding استفاده کنید.'});
  }
  ts.forEachChild(node,visit);
 }
 visit(mod.source);
}
const report={coverage:'declared-static-content',manual_review:unmanaged,limitations:['computed-arrays','indirect-mutation-and-aliases','unknown-external-functions'],unmanaged,mode:apply?'apply':'plan',entry:entryFile,id,kind:destination.kind,fields:fields.map(f=>({...f,location:fieldLabels.get(f.key),inheritedDefault:!Object.hasOwn(settings,f.key)})),files:[...changes.keys()],dependencies:[...external],blockers:findings,unverified:['runtime','TypeScript','SSR','browser','payment','deployment']};
if(findings.length){console.log(JSON.stringify(report,null,2));if(apply)throw Error('ابتدا موارد مشخص‌شده را در سورس یا نگاشت props برطرف کنید. هیچ فایل تغییری نکرد.');process.exitCode=1}
else{
 validateManifest(nextManifest);validateDocument(nextPages[destination.key],destination.kind,nextManifest);
 if(apply){
  const backupDirectory=path.join('.commerce','attachments',id);let backupParent=root;for(const segment of backupDirectory.split(path.sep)){backupParent=path.join(backupParent,segment);if(fs.existsSync(backupParent)&&fs.lstatSync(backupParent).isSymbolicLink())throw Error('پوشهٔ سابقه نباید پیوند باشد.')}fs.mkdirSync(backupDirectory,{recursive:true,mode:0o700});
  const backup=path.join(backupDirectory,'rollback.json');if(fs.existsSync(backup))throw Error('سابقه اتصال موجود است؛ ابتدا وضعیت آن را بررسی کنید.');
  const baseline=new Map([[manifestPath,JSON.stringify(manifest)],[destination.file,JSON.stringify(pages)],[registryPath,registry],...[...modules.values()].map(mod=>[mod.file,mod.text]),...[...cssFiles].map(([file,value])=>[file,typeof value==='string'?value:value.original])]);
  for(const [file]of changes){const current=fs.existsSync(file)?fs.readFileSync(file,'utf8'):null;const expected=baseline.get(file)??null;if(file===manifestPath||file===destination.file){if(JSON.stringify(JSON.parse(current))!==expected)throw Error('فایل هم‌زمان تغییر کرده است: '+file)}else if(current!==expected)throw Error('فایل هم‌زمان تغییر کرده است: '+file)}
  const originals=[...changes].map(([file,next])=>({file,before:fs.existsSync(file)?fs.readFileSync(file,'utf8'):null,after:hash(next)}));
  fs.writeFileSync(backup,JSON.stringify({id,created_at:new Date().toISOString(),files:originals},null,2),{flag:'wx',mode:0o600});
  const written=[];
  try{for(const [file,next]of changes){const expected=originals.find(item=>item.file===file).before;if((fs.existsSync(file)?fs.readFileSync(file,'utf8'):null)!==expected)throw Error('فایل هم‌زمان تغییر کرد: '+file);if(fs.existsSync(file))writeSource(file,next);else fs.writeFileSync(file,next,{flag:'wx'});written.push(file)}}
  catch(error){for(const item of originals.filter(item=>written.includes(item.file)).reverse()){if(hash(fs.readFileSync(item.file,'utf8'))!==item.after)throw Error('ویرایش هم‌زمان حفظ شد؛ بازیابی دستی از '+backup+' لازم است.');if(item.before===null)fs.unlinkSync(item.file);else writeSource(item.file,item.before)}fs.rmSync(backup,{force:true});throw error}
 }
 console.log(JSON.stringify(report,null,2));
}
