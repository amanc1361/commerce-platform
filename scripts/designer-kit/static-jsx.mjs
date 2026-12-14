import ts from "typescript";

// Read the tree only. Never import the designer's module or evaluate its expressions.
export function readStaticJSX(source) {
  function fail(node, reason="این قسمت نیاز به اتصال دستی دارد.") {
    const {line,character}=source.getLineAndCharacterOfPosition(node.getStart(source));
    throw Error(source.fileName+":"+(line+1)+":"+(character+1)+" — "+reason+" هیچ تغییری ثبت نشد.");
  }
  if(source.parseDiagnostics.length)fail(source,"ساختار JSX معتبر نیست.");
  const constants=new Map();
  function unwrap(node) {
    while(ts.isParenthesizedExpression(node))node=node.expression;
    return node;
  }
  function literal(node) {
    node=unwrap(node);
    if(ts.isStringLiteralLike(node))return node.text;
    if(ts.isNumericLiteral(node)&&Number.isFinite(Number(node.text)))return Number(node.text);
    if(ts.isIdentifier(node)&&constants.has(node.text))return constants.get(node.text);
    fail(node,"فقط متن، عدد یا ثابت محلی مجاز است.");
  }
  function declaration(statement) {
    if(!ts.isVariableStatement(statement)||!(statement.declarationList.flags&ts.NodeFlags.Const))fail(statement);
    for(const entry of statement.declarationList.declarations){
      if(!ts.isIdentifier(entry.name)||!entry.initializer||constants.has(entry.name.text))fail(entry);
      constants.set(entry.name.text,literal(entry.initializer));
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
    if(ts.isImportDeclaration(statement)&&!statement.importClause&&/^\.\/[a-zA-Z0-9_-]+\.css$/.test(statement.moduleSpecifier.text)){
      if(stylesheet)fail(statement,"برای هر بخش یک فایل CSS مستقل قرار دهید.");
      stylesheet=statement.moduleSpecifier.text;
      continue;
    }
    declaration(statement);
  }
  if(ts.isArrowFunction(root)||ts.isFunctionDeclaration(root)||ts.isFunctionExpression(root))root=component(root);
  return {root,literal,fail,stylesheet};
}
