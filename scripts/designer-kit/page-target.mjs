// The studio uses the same page:<key> scopes as the importer's page mappings.
// A scope selects a JSON property, never a filesystem path supplied by a user.
export function pageTarget(scope){
  if(["home","category","product","page"].includes(scope))
    return {file:"theme/pages.json",kind:scope,key:scope};
  if(typeof scope==="string"&&/^page:[A-Za-z0-9_-]{1,80}$/.test(scope))
    return {file:"theme/content-pages.json",kind:"page",key:scope.slice(5)};
  throw Error("نشانی صفحه معتبر نیست.");
}
