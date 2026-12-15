import {swiperReader} from "./swiper-import.mjs";
import ts from "typescript";

// Read the tree only. Never import the designer's module or evaluate its expressions.
export function readStaticJSX(source) {
  function fail(node, reason="این قسمت نیاز به اتصال دستی دارد.") {
    const {line,character}=source.getLineAndCharacterOfPosition(node.getStart(source));
    throw Error(source.fileName+":"+(line+1)+":"+(character+1)+" — "+reason+" هیچ تغییری ثبت نشد.");
  }
  if(source.parseDiagnostics.length)fail(source,"ساختار JSX معتبر نیست.");
  const swiper=swiperReader((node,message)=>fail(node??source,message));
  const imageImports=new Map(),constants=new Map(),lists=new Map(),aliases=new Map();
  const helpers=new Map(),active=new Set();
  let scope,instances=0;
  // Each instance gets a fresh prop scope. Do not call the component or copy its code.
  function instantiate(node,render){
    const tag=node.tagName.getText(source);
    if(!helpers.has(tag))return;
    if(active.has(tag)||active.size>=10||++instances>150)fail(node,"تکرار بازگشتی یا تعداد زیاد کامپوننت‌ها مجاز نیست.");
    if(!ts.isJsxSelfClosingElement(node))fail(node,"کامپوننت فرزند را بدون محتوای داخلی استفاده کنید.");
    const fn=helpers.get(tag);
    const [param]=fn.parameters;
    if(!fn.body||fn.asteriskToken||fn.modifiers?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword)||
      fn.parameters.length>1||param&&(param.initializer||param.dotDotDotToken||!ts.isObjectBindingPattern(param.name)))
      fail(fn,"ورودی کامپوننت فرزند را به صورت ({title, image}) تعریف کنید.");
    const props=new Map(),local=new Map();
    for(const attr of node.attributes.properties){
      if(!ts.isJsxAttribute(attr)||!attr.initializer)fail(attr);
      const key=attr.name.getText(source),expr=ts.isJsxExpression(attr.initializer)?attr.initializer.expression:attr.initializer;
      if(!expr||props.has(key)||ts.isStringLiteral(attr.initializer)&&/&(#\d+|\w+);/.test(expr.text))fail(attr);
      props.set(key,literal(expr));
    }
    props.delete("key");
    for(const part of param?.name.elements??[]){
      const key=part.propertyName??part.name;
      if(part.initializer||part.dotDotDotToken||!ts.isIdentifier(part.name)||!ts.isIdentifier(key)||!props.has(key.text)||local.has(part.name.text))
        fail(node,"ورودی‌های "+tag+" را با تعریف آن تطبیق دهید.");
      local.set(part.name.text,props.get(key.text));
      props.delete(key.text);
    }
    if(props.size)fail(node,"ورودی اضافه در "+tag+" پیدا شد.");
    let body=fn.body;
    if(ts.isBlock(body)){
      const [ret]=body.statements;
      if(body.statements.length!==1||!ts.isReturnStatement(ret)||!ret.expression)fail(body,"فرزند باید مستقیماً JSX ثابت برگرداند.");
      body=ret.expression;
    }
    const previous=scope;
    scope=local;
    active.add(tag);
    try{return render(unwrap(body))}
    finally{active.delete(tag);scope=previous}
  }
  const inRow=()=>!!scope;
  function unwrap(node) {
    while(ts.isParenthesizedExpression(node)||ts.isAsExpression(node)||ts.isSatisfiesExpression(node))node=node.expression;
    return node;
  }
  function literal(node) {
    node=unwrap(node);
    if(ts.isStringLiteralLike(node))return node.text;
    if(ts.isNumericLiteral(node)&&Number.isFinite(Number(node.text)))return Number(node.text);
    if(ts.isPropertyAccessExpression(node)&&!node.questionDotToken&&ts.isIdentifier(node.expression)){
      const name=node.expression.text;
      if(node.name.text==="src"&&!scope?.has(name)&&imageImports.has(name))return imageImports.get(name);
      const row=scope?.get(name);
      if(row instanceof Map&&row.has(node.name.text))return row.get(node.name.text);
    }
    if(ts.isIdentifier(node)){
      if(scope?.has(node.text)){
        const value=scope.get(node.text);
        if(!(value instanceof Map))return value;
      }else if(constants.has(node.text)&&!(active.size&&rootLocals.has(node.text)))return constants.get(node.text);
    }
    fail(node,"فقط متن، عدد یا ثابت محلی مجاز است.");
  }
  function rowValue(node){
    node=unwrap(node);
    if(!ts.isObjectLiteralExpression(node))return literal(node);
    const row=new Map();
    for(const prop of node.properties){
      if(!ts.isPropertyAssignment(prop)||!(ts.isIdentifier(prop.name)||ts.isStringLiteral(prop.name))||row.has(prop.name.text))
        fail(prop,"در فهرست فقط کلیدهای یکتا و مقدار ثابت مجاز است.");
      row.set(prop.name.text,literal(prop.initializer));
    }
    return row;
  }
  // Expand a literal list without importing the module or calling its callback.
  function expand(node,render){
    node=unwrap(node);
    if(!ts.isCallExpression(node)||!ts.isPropertyAccessExpression(node.expression)||node.expression.name.text!=="map")return;
    if(scope||node.questionDotToken||node.expression.questionDotToken||node.arguments.length!==1)fail(node);
    const target=unwrap(node.expression.expression);
    const rows=ts.isIdentifier(target)?lists.get(target.text):ts.isArrayLiteralExpression(target)?target.elements.map(rowValue):null;
    if(!rows?.length||rows.length>30)fail(target,"فهرست باید محلی، ثابت و دارای ۱ تا ۳۰ مورد باشد.");
    const fn=node.arguments[0];
    if(!ts.isArrowFunction(fn)||fn.modifiers?.length||fn.parameters.length<1||fn.parameters.length>2||
       fn.parameters.some(p=>p.initializer||p.dotDotDotToken))fail(fn,"برای فهرست یک تابع پیکانی ساده بنویسید.");
    let body=fn.body;
    if(ts.isBlock(body)){
      const [ret]=body.statements;
      if(body.statements.length!==1||!ts.isReturnStatement(ret)||!ret.expression)fail(body);
      body=ret.expression;
    }
    return rows.map((row,index)=>{
      scope=new Map();
      try{
        const assign=(name,value)=>{
          if(!ts.isIdentifier(name)||scope.has(name.text))fail(name);
          scope.set(name.text,value);
        };
        const item=fn.parameters[0].name;
        if(ts.isObjectBindingPattern(item)&&row instanceof Map){
          for(const part of item.elements){
            const key=part.propertyName??part.name;
            if(part.dotDotDotToken||part.initializer||!ts.isIdentifier(key)||!row.has(key.text))fail(part);
            assign(part.name,row.get(key.text));
          }
        }else assign(item,row);
        if(fn.parameters[1])assign(fn.parameters[1].name,index);
        return render(unwrap(body),index);
      }finally{scope=undefined}
    }).join("");
  }
  const rootLocals=new Set();
  function declaration(statement) {
    if(!ts.isVariableStatement(statement)||!(statement.declarationList.flags&ts.NodeFlags.Const))fail(statement);
    for(const entry of statement.declarationList.declarations){
      if(!ts.isIdentifier(entry.name)||!entry.initializer||constants.has(entry.name.text)||lists.has(entry.name.text))fail(entry);
      const value=unwrap(entry.initializer);
      if(ts.isArrayLiteralExpression(value))lists.set(entry.name.text,value.elements.map(rowValue));
      else constants.set(entry.name.text,literal(value));
    }
  }
  function component(fn) {
    if(fn.parameters.length||!fn.body||fn.asteriskToken||fn.modifiers?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword))
      fail(fn,"کامپوننت باید ثابت و بدون ورودی باشد.");
    if(!ts.isBlock(fn.body))return unwrap(fn.body);
    const statements=[...fn.body.statements];
    const last=statements.pop();
    if(!last||!ts.isReturnStatement(last)||!last.expression)fail(fn,"خروجی مستقیم JSX پیدا نشد.");
    for(const statement of statements){
      declaration(statement);
      for(const entry of statement.declarationList.declarations)rootLocals.add(entry.name.text);
    }
    return unwrap(last.expression);
  }
  const statements=source.statements.filter(s=>!ts.isEmptyStatement(s));
  if(statements.length&&ts.isExpressionStatement(statements[0])&&ts.isStringLiteral(statements[0].expression)&&statements[0].expression.text==="use client")statements.shift();
  let exported;
  if(statements.length&&ts.isExportAssignment(statements.at(-1))){
    const statement=statements.pop();
    if(statement.isExportEquals)fail(statement);
    exported=unwrap(statement.expression);
  }
  const last=statements.at(-1);
  let root;
  if(exported&&!ts.isIdentifier(exported)){
    root=exported;
  }else if(last&&ts.isFunctionDeclaration(last)){
    if(exported&&last.name?.text!==exported.text)fail(last);
    statements.pop();
    root=last;
  }else if(last&&ts.isVariableStatement(last)&&last.declarationList.declarations.length===1){
    const [entry]=last.declarationList.declarations;
    if(!(last.declarationList.flags&ts.NodeFlags.Const)||!ts.isIdentifier(entry.name)||!entry.initializer||
       (exported&&entry.name.text!==exported.text))fail(last);
    statements.pop();
    root=unwrap(entry.initializer);
  }else if(!exported&&last&&ts.isExpressionStatement(last)){
    statements.pop();
    root=unwrap(last.expression);
  }else fail(source,"یک کامپوننت ثابت یا قطعه JSX لازم است.");
  let stylesheet;
  for(const statement of statements){
    if(swiper.readImport(statement))continue;
    if(ts.isImportDeclaration(statement)&&statement.importClause&&statement.moduleSpecifier.text==="react")continue;
    // Keep only the relative asset name. Never resolve a designer's import on disk.
    if(ts.isImportDeclaration(statement)&&statement.importClause?.name&&!statement.importClause.namedBindings&&
       !statement.importClause.isType&&!statement.attributes&&/^(?:\.\.?\/)[^?#:\\]+\.(?:png|jpe?g|webp)$/i.test(statement.moduleSpecifier.text)){
      const name=statement.importClause.name.text;
      if(constants.has(name)||lists.has(name)||aliases.has(name))fail(statement);
      imageImports.set(name,statement.moduleSpecifier.text);
      constants.set(name,statement.moduleSpecifier.text);
      continue;
    }
    if(ts.isImportDeclaration(statement)&&statement.importClause?.name&&!statement.importClause.namedBindings&&
       ["next/image","next/link"].includes(statement.moduleSpecifier.text)){
      aliases.set(statement.importClause.name.text,statement.moduleSpecifier.text==="next/image"?"img":"a");
      continue;
    }
    if(ts.isImportDeclaration(statement)&&!statement.importClause&&/^\.\/[a-zA-Z0-9_-]+\.css$/.test(statement.moduleSpecifier.text)){
      if(stylesheet)fail(statement,"برای هر بخش یک فایل CSS مستقل قرار دهید.");
      stylesheet=statement.moduleSpecifier.text;
      continue;
    }
    const entry=ts.isVariableStatement(statement)&&statement.declarationList.flags&ts.NodeFlags.Const&&statement.declarationList.declarations.length===1
      ?statement.declarationList.declarations[0]:undefined;
    const fn=ts.isFunctionDeclaration(statement)?statement:entry?.initializer&&unwrap(entry.initializer);
    const name=entry?.name??fn?.name;
    if(fn&&(ts.isFunctionDeclaration(fn)||ts.isArrowFunction(fn))&&name&&ts.isIdentifier(name)&&/^[A-Z]/.test(name.text)){
      if(helpers.has(name.text)||aliases.has(name.text)||constants.has(name.text))fail(name);
      helpers.set(name.text,fn);
      continue;
    }
    if(ts.isImportDeclaration(statement))fail(statement,"وابستگی پشتیبانی نمی‌شود. برای کارت ثابت، پوشهٔ طرح را انتخاب کنید یا کارت را در همین فایل تعریف کنید.");
    declaration(statement);
  }
  if(ts.isArrowFunction(root)||ts.isFunctionDeclaration(root)||ts.isFunctionExpression(root))root=component(root);
  return {root,instantiate,literal,fail,stylesheet,expand,inRow,aliases,swiper};
}
