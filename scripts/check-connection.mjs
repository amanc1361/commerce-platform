import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {checkProject,definitions} from '@commerce/next-storefront/theme-tools';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(process.argv.length>2)throw Error('This command checks the connection without changing the store; no options are needed.');
if(fs.existsSync(path.join(root,'.env.local')))process.loadEnvFile(path.join(root,'.env.local'));
const {manifest,capabilities,pageDefinitions}=checkProject(root);
const base=(process.env.INTERNAL_API_URL||'').replace(/\/$/,'');
const origin=process.env.STOREFRONT_VERIFY_URL||process.env.PUBLIC_URL;
if(!base||!origin)throw Error('Set INTERNAL_API_URL and STOREFRONT_VERIFY_URL (or PUBLIC_URL). No admin credentials are required.');
async function get(url){
 const response=await fetch(url,{signal:AbortSignal.timeout(15000),redirect:'error'});
 if(!response.ok)throw Error(`Connection check failed with HTTP ${response.status}`);
 try{return await response.json()}catch{throw Error('Connection check returned invalid JSON')}
}
const [runtime,profile,products]=await Promise.all([
 get(new URL('/api/commerce/manifest',origin)),
 get(base+'/store-profile'),
 get(base+'/products?view=card&limit=1'),
]);
if(!isDeepStrictEqual(runtime.manifest,manifest)||!Array.isArray(runtime.sections)||[...definitions(manifest).keys()].some(type=>!runtime.sections.includes(type)))throw Error('Running theme manifest or component registry does not match this project.');
if(pageDefinitions.length&&!isDeepStrictEqual(runtime.pages,pageDefinitions))throw Error('Running page definitions do not match this project.');
if(capabilities&&!isDeepStrictEqual(runtime.capabilities,capabilities))throw Error('Running theme routes do not match this project.');
if(!runtime.themes?.includes(manifest.id)||runtime.versions?.[manifest.id]!==manifest.version)throw Error('Running theme identity or version is missing.');
if(!runtime.features?.includes('scoped-preview-v1'))throw Error('Update the theme SDK and manifest route to support scoped preview before importing this theme.');
if(!profile.data||typeof profile.data.name!=='string'||!Array.isArray(products.data))throw Error('Store API does not return the expected profile and catalog contract.');
console.log(JSON.stringify({theme:`${manifest.id}@${manifest.version}`,store:profile.data.name,catalog:products.data.length?'available':'empty',routes:Object.keys(capabilities||{}),mode:'read-only'},null,2));
console.log('Connection verified. To publish, pack the theme and activate it through the admin theme importer.');
