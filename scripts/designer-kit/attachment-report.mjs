import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {attachedRevision} from './attached-sections.mjs';

// A source coverage report, not proof of runtime behavior or successful delivery.
export function attachmentReport(type){
 const revision=attachedRevision(type);
 const limit=500;let omitted=0;
 const manifest=JSON.parse(fs.readFileSync('theme/manifest.json','utf8'));
 const definition=manifest.sections.find(section=>section.type===type);
 if(!definition)throw Error('تعریف بخش در قالب پیدا نشد.');
 const inventory=JSON.parse(fs.readFileSync('theme/attached-'+type+'.sources.json','utf8'));
 const keys=new Set(definition.fields.map(field=>field.key)),used=new Set(),findings=[],blocking=[];
 const add=(file,node,source,kind,reason)=>{if(['source-error','missing-definition'].includes(kind))blocking.push({file,line:source.getLineAndCharacterOfPosition(node.getStart(source)).line+1,kind,reason});if(findings.length>=limit){omitted++;return}findings.push({file,line:source.getLineAndCharacterOfPosition(node.getStart(source)).line+1,kind,reason})};
 for(const file of [...new Set([...inventory.files,'theme/attached-'+type+'.tsx'])]){
  if(!/\.[jt]sx?$/.test(file))continue;
  const text=fs.readFileSync(path.resolve(file),'utf8'),source=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true,/\.[jt]sx$/.test(file)||file.endsWith('.js')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  if(source.parseDiagnostics.length){const issue={file,line:1,kind:'source-error',reason:'سورس قابل تجزیه نیست؛ پوشش این فایل بررسی نشد.'};blocking.push(issue);if(findings.length<limit)findings.push(issue);else omitted++;continue}
  const helpers=new Map();
  for(const statement of source.statements)if(ts.isImportDeclaration(statement)&&statement.moduleSpecifier.text==='@commerce/next-storefront/attached'&&statement.importClause?.namedBindings&&ts.isNamedImports(statement.importClause.namedBindings))for(const item of statement.importClause.namedBindings.elements)helpers.set(item.name.text,item.propertyName?.text??item.name.text);
  for(const statement of source.statements)if(ts.isImportDeclaration(statement)&&statement.moduleSpecifier.text==='@commerce/next-storefront/component-content'&&statement.importClause?.namedBindings&&ts.isNamedImports(statement.importClause.namedBindings))for(const item of statement.importClause.namedBindings.elements)helpers.set(item.name.text,item.propertyName?.text??item.name.text);
  function visit(node){
   if(ts.isCallExpression(node)&&ts.isIdentifier(node.expression)){
    const helper=helpers.get(node.expression.text);
    if(helper==='readComponentProp'){
     const schema=node.arguments[2];
     const key=schema&&ts.isObjectLiteralExpression(schema)&&schema.properties.find(property=>ts.isPropertyAssignment(property)&&!ts.isComputedPropertyName(property.name)&&property.name.text==='key');
     const field=key?.initializer;
     if(field&&ts.isStringLiteral(field)){used.add(field.text);if(!keys.has(field.text))add(file,node,source,'missing-definition','ورودی کامپوننت به فیلد تعریف‌نشده اشاره می‌کند: '+field.text)}
    }
    if(['contentValue','contentURL','contentRows','contentSrcSet'].includes(helper)){
     const field=node.arguments[1];if(field&&ts.isStringLiteral(field)){used.add(field.text);if(!keys.has(field.text))add(file,node,source,'missing-definition','اتصال به فیلدی است که در manifest تعریف نشده است: '+field.text)}
    }
    if(['contentStyle','contentBackground'].includes(helper)){
     const map=node.arguments[1];if(map&&ts.isObjectLiteralExpression(map))for(const property of map.properties)if(ts.isPropertyAssignment(property)&&ts.isStringLiteral(property.initializer)){used.add(property.initializer.text);if(!keys.has(property.initializer.text))add(file,property,source,'missing-definition','فیلد پس‌زمینه در manifest تعریف نشده است: '+property.initializer.text)}
    }
   }
   if(ts.isJsxText(node)&&node.text.trim()&&ts.isJsxElement(node.parent)&&/^(h[1-6]|p|span|a|button|li|label|summary|strong|small)$/.test(node.parent.openingElement.tagName.getText(source)))add(file,node,source,'static-content','متن ثابت هنوز به فیلد محتوا متصل نیست.');
   if(ts.isJsxAttribute(node)&&['src','srcSet','poster','href'].includes(node.name.getText(source))){
    const expression=node.initializer&&(ts.isJsxExpression(node.initializer)?node.initializer.expression:node.initializer);
    if(expression&&ts.isStringLiteralLike(expression))add(file,node,source,'static-media','نشانی ثابت در سورس باقی مانده است؛ ممکن است منبع فنی یا محتوای متصل‌نشده باشد.');
   }
   if(ts.isJsxExpression(node)&&node.expression&&ts.isJsxElement(node.parent)){
    const expression=node.expression,helper=ts.isCallExpression(expression)&&ts.isIdentifier(expression.expression)&&helpers.get(expression.expression.text);
    if(!['contentValue','contentURL','contentRows','contentSrcSet'].includes(helper)&&!ts.isStringLiteralLike(expression)&&!ts.isJsxElement(expression)&&!ts.isJsxSelfClosingElement(expression)){
     const business=/(?:product|store|category|price|inventory|cart|payment|variant|purchase|reserved)/i.test(expression.getText(source));
     add(file,node,source,business?'business-data':'dynamic-content',business?'داده یا کنترل فروش حفظ شده است؛ اتصال واقعی به هسته باید بررسی شود.':'عبارت پویا حفظ شده است؛ قابل‌ویرایش‌بودن آن از پنل از این گزارش اثبات نمی‌شود.');
    }
   }
   ts.forEachChild(node,visit);
  }
  visit(source);
 }
 for(const field of definition.fields)if(!used.has(field.key))findings.push({file:'theme/manifest.json',line:1,kind:'unreferenced-field',reason:'ارجاع مستقیم به فیلد پیدا نشد؛ ممکن است اتصال دستی یا فایل خارج از پوشش باشد: '+field.key});
 return {type,label:definition.label,revision,coverage:'declared-static-content',limitations:['computed-arrays','indirect-mutation-and-aliases','unknown-external-functions'],manual_review:findings.filter(item=>['dynamic-content','business-data','static-content','static-media','unreferenced-field'].includes(item.kind)).slice(0,limit),fields:definition.fields.length,referenced:[...used].filter(key=>keys.has(key)).length,blocking,findings:findings.slice(0,limit),truncated:omitted>0||findings.length>limit,omitted,unverified:['runtime','SSR','browser','payment','three-independent-designs']};
}
