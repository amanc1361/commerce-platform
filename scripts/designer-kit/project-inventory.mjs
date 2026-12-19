import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import ts from 'typescript';

const ignored=new Set(['node_modules','.git','.next','.commerce','.aws','.codex','.agents','vendor','dist','build','coverage','out']);
const sourceExtension=/\.(?:[cm]?[jt]sx?|html?|css|scss|sass|less)$/i;
const mediaExtension=/\.(?:png|jpe?g|webp|avif|gif|svg|ico|woff2?|ttf|otf|mp4|webm)$/i;
const limit={files:5000,sourceBytes:40*1024*1024,fileBytes:1024*1024};
const slash=value=>value.split(path.sep).join('/');

/** Source discovery for a coding agent, never a renderer or a claim of CMS coverage. */
export function projectInventory(folder){
 const root=fs.realpathSync(folder),files=[],skipped=[];let sourceBytes=0;
 function walk(directory){
  for(const entry of fs.readdirSync(directory,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
   if(entry.name.startsWith('.')||ignored.has(entry.name))continue;
   const full=path.join(directory,entry.name),relative=slash(path.relative(root,full));
   if(entry.isSymbolicLink()){skipped.push({file:relative,reason:'symlink'});continue;}
   if(entry.isDirectory()){walk(full);continue;}
   if(!entry.isFile()||!sourceExtension.test(entry.name)&&!mediaExtension.test(entry.name))continue;
   if(files.length>=limit.files)throw Error('Project inventory exceeds 5000 files; select the template source directory.');
   const stat=fs.lstatSync(full);
   if(sourceExtension.test(entry.name)&&stat.size>limit.fileBytes){skipped.push({file:relative,reason:'source-over-1MiB'});continue;}
   const item={file:relative,bytes:stat.size};
   if(sourceExtension.test(entry.name)){
    sourceBytes+=stat.size;if(sourceBytes>limit.sourceBytes)throw Error('Project source exceeds 40MiB.');
    item.text=fs.readFileSync(full,'utf8');
   }
   files.push(item);
  }
 }
 walk(root);
 const known=new Set(files.map(item=>item.file));
 const components=[],pages=[],styles=[],media=[],shared=[];
 function resolve(from,spec){
  const bases=spec.startsWith('.')?[path.posix.normalize(path.posix.join(path.posix.dirname(from),spec))]:
   spec.startsWith('@/')?[spec.slice(2),'src/'+spec.slice(2)]:[];
  for(const base of bases)for(const suffix of ['','.tsx','.ts','.jsx','.js','.mjs','.json','/index.tsx','/index.ts','/index.jsx','/index.js'])if(known.has(base+suffix))return base+suffix;
 }
 for(const item of files){
  const {file,text}=item;
  if(mediaExtension.test(file)){media.push({file,bytes:item.bytes});continue;}
  if(/\.(?:css|scss|sass|less)$/i.test(file)){
   styles.push({file,backgroundCandidates:(text.match(/url\s*\(/g)??[]).length});continue;
  }
  const html=/\.html?$/i.test(file),dependencies=[],unresolvedImports=[],candidates=[];
  const add=(node,kind,detail)=>candidates.push({line:ast.getLineAndCharacterOfPosition(node.getStart(ast)).line+1,kind,...(detail?{detail}:{})});
  const ast=html?undefined:ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true,/\.[jt]sx?$/.test(file)?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  if(ast){
   function dependency(node,spec){
    const target=resolve(file,spec);
    if(target)dependencies.push(target);
    else if(spec.startsWith('.')||spec.startsWith('@/'))unresolvedImports.push({line:ast.getLineAndCharacterOfPosition(node.getStart(ast)).line+1,reason:'local-import-needs-resolution'});
   }
   function visit(node){
    if((ts.isImportDeclaration(node)||ts.isExportDeclaration(node))&&node.moduleSpecifier&&ts.isStringLiteralLike(node.moduleSpecifier))dependency(node,node.moduleSpecifier.text);
    if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword){
     if(node.arguments.length===1&&ts.isStringLiteralLike(node.arguments[0]))dependency(node,node.arguments[0].text);
     else add(node,'dynamic-import-needs-review');
    }
    if(ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node)){
     const tag=node.tagName.getText(ast),kind=/^(header|footer|nav)$/i.test(tag)?'shared-layout':/tab/i.test(tag)?'tabs':/slider|swiper|carousel/i.test(tag)?'slider':/^(img|Image|picture|source|video)$/i.test(tag)?'media':/^(section|article)$/i.test(tag)?'section':undefined;
     if(kind)add(node,kind,tag);
     if(/header|footer|menu|navigation/i.test(tag)&&kind!=='shared-layout')add(node,'shared-component',tag);
    }
    if(ts.isJsxText(node)&&node.text.trim())add(node,'text');
    if(ts.isArrayLiteralExpression(node))add(node,'list-needs-classification');
    if(ts.isPropertyAssignment(node)&&/^(autoplay|delay|interval|duration|speed|loop|effect)$/i.test(node.name.getText(ast)))add(node,'behavior',node.name.getText(ast));
    if(ts.isPropertyAccessExpression(node)&&/^(price|price_rial|inventory|stock|product_id|variant_id)$/i.test(node.name.text))add(node,'business-source',node.name.text);
    ts.forEachChild(node,visit);
   }
   visit(ast);
  }else{
   // HTML is data. Do not execute scripts, plugins or package lifecycle hooks.
   for(const match of text.matchAll(/<(header|footer|nav|section|article|img|picture|source|video)\b/gi)){
    candidates.push({line:text.slice(0,match.index).split('\n').length,kind:/header|footer|nav/i.test(match[1])?'shared-layout':/section|article/i.test(match[1])?'section':'media',detail:match[1].toLowerCase()});
   }
  }
  const record={file,sha256:createHash('sha256').update(text).digest('hex'),dependencies:[...new Set(dependencies)],unresolvedImports,candidates,parseErrors:ast?.parseDiagnostics.length??0};
  components.push(record);
  if(/(?:^|\/)(?:layout|_app|_document)\.[jt]sx?$/.test(file))shared.push(file);
  const app=file.match(/^(?:src\/)?app\/(.*\/)?page\.[jt]sx?$/);
  const old=file.match(/^(?:src\/)?pages\/(.+)\.[jt]sx?$/);
  if(app){
   const segments=(app[1]??'').split('/').filter(Boolean);
   const complex=segments.some(segment=>segment.startsWith('@')||segment.startsWith('_')||/^\(\./.test(segment));
   const visible=segments.filter(segment=>!/^\([^)]*\)$/.test(segment)&&!segment.startsWith('@'));
   pages.push({file,router:'app',route:'/'+visible.join('/'),needsRouteReview:complex,dynamic:visible.some(segment=>segment.includes('['))});
  }else if(old&&!/^(?:api\/|_)/.test(old[1])){
   const route='/'+old[1].replace(/(?:^|\/)index$/,'');
   pages.push({file,router:'pages',route,dynamic:route.includes('['),needsRouteReview:false});
  }else if(html)pages.push({file,router:'html',routeSuggestion:'/'+file.replace(/\.html?$/i,'').replace(/(?:^|\/)index$/,''),needsRouteReview:true});
 }
 const graph=new Map(components.map(item=>[item.file,item]));
 for(const page of pages){
  const visited=new Set();function visit(file){if(visited.has(file))return;visited.add(file);for(const dep of graph.get(file)?.dependencies??[])visit(dep);}
  visit(page.file);page.sourceFiles=[...visited];
 }
 return {format:'commerce-project-inventory-v1',status:'discovered-not-connected',pages,sharedLayoutFiles:shared,components,styles,media,skipped,limitations:[
  'Heuristics are candidates for the coding agent, not proof of editable content or preserved behavior.',
  'Custom aliases, re-exports, dynamic rendering, HTML script behavior, shared layout ancestry and route rewrites require source review.',
  'No application code, configuration, scripts, AI service, API request, tests or build was executed.',
  'No source text, content values, environment files or credentials are included in this report.',
 ]};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2);if(args.length!==1)throw Error('commerce:inventory -- PATH_TO_TEMPLATE');
 console.log(JSON.stringify(projectInventory(args[0]),null,2));
}
