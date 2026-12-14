import ts from "typescript";

// Read the tree only. Never import the designer's module or evaluate its expressions.
export function readStaticJSX(source) {
  function fail(node, reason="این قسمت نیاز به اتصال دستی دارد.") {
    const {line,character}=source.getLineAndCharacterOfPosition(node.getStart(source));
    throw Error(source.fileName+":"+(line+1)+":"+(character+1)+" — "+reason+" هیچ تغییری ثبت نشد.");
  }
  if(source.parseDiagnostics.length)fail(source,"ساختار JSX معتبر نیست.");
  const imageImports=new Map(),constants=new Map(),lists=new Map(),aliases=new Map();
  let scope;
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
      }else if(constants.has(node.text))return constants.get(node.text);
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
    statements.forEach(declaration);
    return unwrap(last.expression);
  }
  const statements=source.statements.filter(s=>!ts.isEmptyStatement(s));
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
    declaration(statement);
  }
  if(ts.isArrowFunction(root)||ts.isFunctionDeclaration(root)||ts.isFunctionExpression(root))root=component(root);
  return {root,literal,fail,stylesheet,expand,inRow,aliases};
}
