import fs from 'node:fs';
if(fs.existsSync('.env.local'))process.loadEnvFile('.env.local');
const manifest=JSON.parse(fs.readFileSync(new URL('../theme/manifest.json',import.meta.url),'utf8'));
const base=(process.env.COMMERCE_ADMIN_API_URL||process.env.INTERNAL_API_URL||'').replace(/\/$/,'');
if(!base)throw new Error('COMMERCE_ADMIN_API_URL is required');
let token=process.env.COMMERCE_ADMIN_TOKEN;
async function request(path,method='GET',body){const response=await fetch(base+path,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:`Bearer ${token}`}:{})},body:body?JSON.stringify(body):undefined});const result=await response.json();if(!response.ok)throw new Error(result.error?.message||`API ${response.status}`);return result.data||result}
if(!token){const username=process.env.COMMERCE_ADMIN_USERNAME,password=process.env.COMMERCE_ADMIN_PASSWORD;if(!username||!password)throw new Error('Set a private admin token or admin username/password in the shell');const session=await request('/auth/password','POST',{username,password});token=session.access_token}
await request('/admin/storefront/themes','POST',manifest);
console.log(`Registered ${manifest.id}@${manifest.version}`);
if(process.argv.includes('--activate')){
 const origin=process.env.STOREFRONT_VERIFY_URL;if(!origin)throw new Error('STOREFRONT_VERIFY_URL is required before activating a theme');
 const verification=await fetch(new URL('/api/commerce/manifest',origin));if(!verification.ok)throw new Error('Independent Next.js application is not ready');
 const installed=await verification.json();if(installed.manifest.id!==manifest.id||installed.manifest.version!==manifest.version||manifest.sections.some(section=>!installed.sections.includes(section.type)))throw new Error('Deployed Next.js components do not match the manifest');
 const templates=await request('/admin/storefront/templates');
 for(const template of templates.filter(t=>t.key==='default')){
  const document=structuredClone(template.document);document.theme=manifest.id;document.theme_version=manifest.version;
  if(manifest.sections.some(s=>s.type==='size-guide')&&template.kind==='product'&&!document.sections.some(s=>s.type==='size-guide'))document.sections.push({id:'size-guide',type:'size-guide',settings:{title:'راهنمای سایز',unit:'سانتی‌متر',notice:'true'},blocks:[{id:'medium',title:'M',text:'دور سینه ۹۶ تا ۱۰۰'},{id:'large',title:'L',text:'دور سینه ۱۰۲ تا ۱۰۶'}]});
  const saved=await request(`/admin/storefront/templates/${template.id}`,'PUT',{revision:template.revision,document});
  await request(`/admin/storefront/templates/${template.id}/publish`,'POST',{revision:saved.revision});
  console.log(`Activated ${template.kind} template`);
 }
}
