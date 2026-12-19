import fs from 'node:fs';
import {buildPageDefinitions,validateManifest} from '@commerce/next-storefront/theme-tools';

const args=process.argv.slice(2),apply=args.includes('--apply'),publish=args.includes('--publish');
if(fs.existsSync('.env.local')){
 if(fs.lstatSync('.env.local').isSymbolicLink()||!fs.statSync('.env.local').isFile())throw Error('Expected a regular private environment file');
 process.loadEnvFile('.env.local');
}
if(args.some(arg=>!['--apply','--publish'].includes(arg))||publish&&!apply)throw Error('commerce:register [--apply [--publish]]');
function json(file,optional=false){
 if(optional&&!fs.existsSync(file))return {};
 if(fs.lstatSync(file).isSymbolicLink()||!fs.statSync(file).isFile())throw Error('Expected a regular contract file');
 return JSON.parse(fs.readFileSync(file,'utf8'));
}
const manifest=validateManifest(json('theme/manifest.json'));
const pages=buildPageDefinitions(manifest,json('theme/pages.json'),json('theme/content-pages.json',true),json('theme/page-mappings.json',true));
if(!apply){console.log(JSON.stringify({mode:'plan',theme:manifest.id,version:manifest.version,pages:pages.map(({kind,key,name})=>({kind,key,name})),existing:'preserve without overwriting'},null,2));}
else{
 const token=process.env.COMMERCE_ADMIN_TOKEN,rawURL=process.env.INTERNAL_API_URL;
 if(!token||!rawURL)throw Error('Provide private COMMERCE_ADMIN_TOKEN and INTERNAL_API_URL in the process environment');
 const api=new URL(rawURL);
 if(!['localhost','127.0.0.1','[::1]'].includes(api.hostname)||!['http:','https:'].includes(api.protocol)||api.username||api.password||api.search||api.hash||api.pathname.replace(/\/$/,'')!=='/api/v1')throw Error('Content bootstrap is restricted to the explicitly configured local devbox /api/v1');
 async function request(route,method='GET',body){
  const response=await fetch(api.href.replace(/\/$/,'')+route,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('Content registration stopped: '+method+' '+route+' HTTP '+response.status+'. Existing content was not replaced.');
  if(response.status===204)return undefined;
  const payload=await response.json();return payload.data;
 }
 // The existing endpoint accepts identical immutable versions and rejects a
 // different manifest under the same identity; never suppress that conflict.
 await request('/admin/storefront/themes','POST',manifest);
 const existing=await request('/admin/storefront/templates');
 if(!Array.isArray(existing))throw Error('Unexpected template catalog response');
 const results=[];
 for(const {kind,key,name,document}of pages){
  let template=existing.find(item=>item.kind===kind&&item.key===key);
  if(template){results.push({kind,key,status:'preserved-existing'});continue;}
  template=await request('/admin/storefront/templates','POST',{kind,key,name,document});
  if(!template?.id||!Number.isSafeInteger(template.revision))throw Error('Unexpected template creation response');
  existing.push(template);
  if(publish)await request('/admin/storefront/templates/'+encodeURIComponent(template.id)+'/publish','POST',{revision:template.revision});
  results.push({kind,key,status:publish?'created-and-published':'created-draft'});
 }
 console.log(JSON.stringify({mode:'local-bootstrap',results},null,2));
}
