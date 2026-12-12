#!/usr/bin/env python3
"""Build a source-free API reference from the router, Go types and curated contracts."""
import argparse, copy, json, pathlib, re
import yaml
ROOT=pathlib.Path(__file__).resolve().parents[2]
p=argparse.ArgumentParser();p.add_argument('catalog');p.add_argument('output');a=p.parse_args()
out=pathlib.Path(a.output);out.mkdir(parents=True,exist_ok=True)
catalog=json.loads(pathlib.Path(a.catalog).read_text());base=yaml.safe_load((ROOT/'contracts/openapi.yaml').read_text());extra=json.loads((ROOT/'contracts/storefront.openapi.json').read_text())
def expand(v):
    if isinstance(v,dict):
        if v.get('$ref') == './storefront.schema.json':return {'$ref':'#/components/schemas/StorefrontDocument'}
        if '$ref' in v and v['$ref'].startswith('./storefront.openapi.json#'):
            ptr=extra
            for key in v['$ref'].split('#/',1)[1].split('/'):ptr=ptr[key.replace('~1','/').replace('~0','~')]
            return expand(copy.deepcopy(ptr))
        return {k:expand(x) for k,x in v.items()}
    if isinstance(v,list):return [expand(x) for x in v]
    return v
base=expand(base)
spec={'openapi':'3.1.0','info':{'title':'Commerce Platform — Local Frontend Devbox','version':'devbox-1','description':'All live router operations. Monetary values are rial. Schemas extracted from Go types supplement curated documentation; conditional business validation and dynamic JSON require runtime verification. This environment starts with an empty database, console OTP and payments disabled.'},'servers':[{'url':'/'}],'paths':{},'components':copy.deepcopy(base.get('components',{}))}
for section,values in extra.get('components',{}).items():spec['components'].setdefault(section,{}).update(expand(values))
spec['components'].setdefault('schemas',{}).update(catalog['schemas'])
spec['components']['schemas']['StorefrontDocument']=json.loads((ROOT/'contracts/storefront.schema.json').read_text())
spec['components'].setdefault('securitySchemes',{})['bearerAuth']={'type':'http','scheme':'bearer','bearerFormat':'JWT'}
spec['components']['schemas']['DevboxProblem']={'type':'object','properties':{'error':{'type':'object','properties':{'code':{'type':'string'},'message':{'type':'string'}}}}}
operations=[];gaps=[]
for route in catalog['routes']:
    path=route['path'];method=route['method'].lower();short=path.removeprefix('/api/v1');c=route['contract']
    original=copy.deepcopy(base['paths'].get(short,{}));curated=method in original
    op=original.get(method,{})
    group='Admin' if '/admin/' in path else 'Customer' if route['authenticated'] else 'Public'
    op.setdefault('tags',[group]);op.setdefault('summary',route['handler']);op['operationId']=method+'_'+re.sub(r'[^a-zA-Z0-9]+','_',path).strip('_')
    op['x-contract-origin']='curated + Go type inference' if curated else 'Go type inference'
    op['x-handler']=route['handler'];op['x-authenticated']=route['authenticated']
    op.setdefault('security',[{'bearerAuth':[]}] if route['authenticated'] else [])
    params=copy.deepcopy(original.get('parameters',[]))+op.get('parameters',[])
    def add_param(param):
        if not any(x.get('in')==param['in'] and x.get('name')==param['name'] for x in params):params.append(param)
    for key in re.findall(r'\{([^}]+)\}',path):add_param({'name':key,'in':'path','required':True,'schema':{'type':'string'}})
    if '*' in path:path=path.replace('*','{filepath}');add_param({'name':'filepath','in':'path','required':True,'schema':{'type':'string'}})
    for key,shape in c.get('query',{}).items():add_param({'name':key,'in':'query','schema':shape})
    for key,shape in c.get('headers',{}).items():add_param({'name':key,'in':'header','schema':shape})
    if route['path'].startswith('/api/'):
        add_param({'name':'X-Commerce-Client','in':'header','schema':{'type':'string','enum':['storefront','admin'],'default':'admin' if group=='Admin' or short=='/auth/password' else 'storefront'},'description':'Selects separate staff/customer cookies; storefront must use storefront consistently.'})
    if params:op['parameters']=params
    if method not in ('get','head','delete'):
        if 'request' in c:
            content=op.setdefault('requestBody',{}).setdefault('content',{}).setdefault('application/json',{})
            content.setdefault('schema',c['request'])
        if c.get('form'):op['requestBody']={'content':{'multipart/form-data':{'schema':{'type':'object','properties':c['form']}}}}
    responses=op.setdefault('responses',{})
    for code,shape in c.get('responses',{}).items():
        if not code.isdigit():continue
        res=responses.setdefault(code,{'description':'Response inferred from the current handler; shared handlers may return method-dependent shapes.'})
        if code != '204':res.setdefault('content',{}).setdefault('application/json',{}).setdefault('schema',shape)
    for error in c.get('errors',[]):
        code=str(error['status'])
        if not code.isdigit():continue
        res=responses.setdefault(code,{'description':'Runtime error'})
        res.setdefault('content',{}).setdefault('application/json',{}).setdefault('schema',{'$ref':'#/components/schemas/DevboxProblem'})
        res['content']['application/json'].setdefault('examples',{})[error.get('code') or 'error']={'value':{'error':{'code':error['code'],'message':error['message']}}}
    if route['authenticated']:
        for code in ('401','403'):responses.setdefault(code,{'description':'Authentication required or permission denied','content':{'application/json':{'schema':{'$ref':'#/components/schemas/DevboxProblem'}}}})
    if not any(k.startswith('2') for k in responses):
        responses['default']={'description':'Response emitted by a helper, redirect, streamed file or dynamic integration. Inspect runtime headers/body; schema is not inferred.'}
        gaps.append({'method':method.upper(),'path':path,'reason':'Success response emitted by helper/stream/redirect; inspect runtime.'})
    if method in ('post','put','patch') and 'requestBody' not in op:gaps.append({'method':method.upper(),'path':path,'reason':'No direct JSON/form decoder found; may be a bodyless action or helper-parsed body.'})
    if c.get('errors'):op['x-runtime-errors']=c['errors']
    spec['paths'].setdefault(path,{})[method]=op
    operations.append((path,method,op))
# Explicit contract for the gallery's single, transactional Save action.
gallery=spec['paths']['/api/v1/admin/products/{id}/media']['put']
gallery['summary']='ذخیره یک‌جای تغییرات گالری محصول'
gallery['description']='فایل‌های جدید فقط هنگام اقدام ذخیره با POST /api/v1/admin/media بارگذاری می‌شوند. سپس base برابر فهرست دست‌نخورده آخرین دریافت محصول و items برابر فهرست نهایی ارسال می‌شود. رسانه حذف‌شده در items نمی‌آید؛ رسانه جدید id خالی دارد. ترتیب آرایه ترتیب گالری است. تغییر هم‌زمان گالری با 409 رد می‌شود. محصول فعال باید دقیقاً یک تصویر اصلی عمومی داشته باشد. ثبت گالری در یک تراکنش است.'
gallery['requestBody']={'required':True,'content':{'application/json':{'schema':{'type':'object','required':['base','items'],'additionalProperties':False,'properties':{name:{'type':'array','maxItems':100,'items':{'$ref':'#/components/schemas/catalog_AdminMedia'}} for name in ('base','items')}}}}}
# Development-only OTP field is intentionally absent from production contracts.
res=spec['paths']['/api/v1/auth/otp/request']['post']['responses'].setdefault('202',{'description':'Development OTP'})
res.setdefault('content',{}).setdefault('application/json',{})['schema']={'type':'object','properties':{'ok':{'type':'boolean'},'expires_in':{'type':'integer'},'resend_after':{'type':'integer'},'development_code':{'type':'string','description':'Development + console SMS only; use this code for OTP verify.'}}}
def validate_refs(v):
    if isinstance(v,dict):
        if '$ref' in v:
            assert v['$ref'].startswith('#/'), v['$ref']
            target=spec
            for key in v['$ref'][2:].split('/'):target=target[key.replace('~1','/').replace('~0','~')]
        for child in v.values():validate_refs(child)
    elif isinstance(v,list):
        for child in v:validate_refs(child)
def remove_examples(value):
    if isinstance(value,dict):
        value.pop('example',None);value.pop('examples',None)
        for child in value.values():remove_examples(child)
    elif isinstance(value,list):
        for child in value:remove_examples(child)
remove_examples(spec)
remove_examples(catalog)
validate_refs(spec)
(out/'openapi.json').write_text(json.dumps(spec,ensure_ascii=False,indent=2))
(out/'route-catalog.json').write_text(json.dumps(catalog,ensure_ascii=False,indent=2))
(out/'coverage.json').write_text(json.dumps({'router_operations':len(operations),'documented_operations':len(operations),'curated_operations':sum('curated' in o['x-contract-origin'] for _,_,o in operations),'inferred_models':len(catalog['schemas']),'review_items':gaps,'note':'Route coverage is complete; automatic inference does not prove complete business validation or dynamic response shapes.'},ensure_ascii=False,indent=2))
folders={}
for path,method,op in operations:
    headers=[{'key':'X-Commerce-Client','value':'admin' if '/admin/'in path or path=='/api/v1/auth/password' else 'storefront'}]
    url='{{baseUrl}}'+re.sub(r'\{([^}]+)\}',r'{{\1}}',path)
    request={'method':method.upper(),'header':headers,'url':url,'description':op.get('description',op['summary'])+'\nContract origin: '+op['x-contract-origin']}
    if op.get('x-authenticated'):request['auth']={'type':'bearer','bearer':[{'key':'token','value':'{{adminToken}}' if '/admin/'in path else '{{customerToken}}','type':'string'}]}
    contents=op.get('requestBody',{}).get('content',{})
    if 'application/json'in contents:
        body=None
        if path=='/api/v1/auth/password':body={'username':'devbox-admin','password':'{{adminPassword}}'}
        if path=='/api/v1/auth/otp/request':body={'phone':'{{customerPhone}}'}
        if path=='/api/v1/auth/otp/verify':body={'phone':'{{customerPhone}}','code':'{{otpCode}}'}
        request['body']={'mode':'raw','raw':json.dumps(body,ensure_ascii=False,indent=2) if body is not None else '{{requestBody}}','options':{'raw':{'language':'json'}}};headers.append({'key':'Content-Type','value':'application/json'})
    item={'name':method.upper()+' '+path,'request':request}
    if path in ('/api/v1/auth/password','/api/v1/auth/otp/verify'):
        key='adminToken' if path.endswith('password') else 'customerToken'
        item['event']=[{'listen':'test','script':{'type':'text/javascript','exec':[f'if (pm.response.code === 200) pm.collectionVariables.set("{key}", pm.response.json().access_token);']}}]
    if path=='/api/v1/auth/otp/request':item['event']=[{'listen':'test','script':{'type':'text/javascript','exec':['if (pm.response.code === 202) pm.collectionVariables.set("otpCode", pm.response.json().development_code);']}}]
    folders.setdefault(op['tags'][0],[]).append(item)
collection={'info':{'name':'Commerce Frontend Devbox — All Router Operations','schema':'https://schema.getpostman.com/json/collection/v2.1.0/collection.json','description':'Generated examples are structural templates, not guaranteed valid business values. Replace IDs using actual API responses. See coverage.json for inference limits.'},'variable':[{'key':k,'value':v} for k,v in {'baseUrl':'http://localhost:18880','adminPassword':'','adminToken':'','customerToken':'','otpCode':'','slug':'','customerPhone':'','requestBody':''}.items()],'item':[{'name':name,'item':items} for name,items in folders.items()]}
(out/'postman.json').write_text(json.dumps(collection,ensure_ascii=False,indent=2))
print(json.dumps({'operations':len(operations),'models':len(catalog['schemas']),'review_items':len(gaps)}))
