import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {sourceFiles,sourceZip} from '../scripts/designer-kit/archive.mjs';

function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'commerce-kit-test-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const directory of ['scripts','theme'])fs.mkdirSync(path.join(root,directory));
 for(const name of ['init','setup','deliver','archive','write-source'])fs.copyFileSync('scripts/designer-kit/'+name+'.mjs',path.join(root,'scripts',name+'.mjs'));
 return root;
}
function node(script,args=[],options={}){
 const result=spawnSync(process.execPath,[script,...args],{encoding:'utf8',...options});
 assert.ifError(result.error);
 return result;
}
test('source handoff excludes secrets, dependencies, builds and generated archives',t=>{
 const root=fixture(t);
 for(const name of ['.git','node_modules','.next','dist','public'])fs.mkdirSync(path.join(root,name));
 for(const name of ['.env.local','.env.production','.env.example','package.json','package-lock.json'])fs.writeFileSync(path.join(root,name),'test');
 fs.writeFileSync(path.join(root,'public/image.txt'),'public asset');
 fs.writeFileSync(path.join(root,'theme/.env.local'),'nested secret');
 fs.writeFileSync(path.join(root,'dist/previous.zip'),'previous archive');
 const files=sourceFiles(root).map(([name])=>name);
 assert.ok(files.includes('.env.example'));assert.ok(files.includes('package-lock.json'));assert.ok(files.includes('public/image.txt'));
 assert.ok(!files.some(name=>name.includes('.env.local')||name.startsWith('dist/')||name.startsWith('.next/')||name.startsWith('node_modules/')));
 const out=path.join(root,'dist/source.zip');sourceZip(root,out);assert.equal(fs.readFileSync(out).readUInt32LE(),0x04034b50);
 fs.writeFileSync(path.join(root,'theme/private.key'),'private key');
 assert.throws(()=>sourceFiles(root),/Private key/);
});
test('theme init changes identity and version without replacing page content',t=>{
 const root=fixture(t);
 fs.writeFileSync(path.join(root,'theme/manifest.json'),JSON.stringify({id:'studio',version:'1.1.0',label:'قالب من'}));
 const doc={theme:'studio',theme_version:'1.1.0',sections:[{id:'copy',settings:{title:'My saved content'}}]};
 for(const name of ['pages','content-pages'])fs.writeFileSync(path.join(root,'theme/'+name+'.json'),JSON.stringify({about:doc}));
 fs.writeFileSync(path.join(root,'theme/index.tsx'),'export const studio={id:manifest.id,label:manifest.label};');
 fs.writeFileSync(path.join(root,'theme/theme.css'),'.sf-theme-studio{color:red}');
 fs.writeFileSync(path.join(root,'.env.example'),'STOREFRONT_THEME=studio\n');
 let result=node(path.join(root,'scripts/init.mjs'),['--id','my-store','--name','قالب من','--version','2.0.0']);
 assert.equal(result.status,0,result.stderr);
 const changed=JSON.parse(fs.readFileSync(path.join(root,'theme/pages.json')));
 assert.equal(changed.about.theme,'my-store');assert.equal(changed.about.theme_version,'2.0.0');assert.equal(changed.about.sections[0].settings.title,'My saved content');
 assert.match(fs.readFileSync(path.join(root,'theme/theme.css'),'utf8'),/sf-theme-my-store/);
 result=node(path.join(root,'scripts/init.mjs'),['--id','reference']);assert.notEqual(result.status,0);
});
test('setup keeps existing environment and uses locked install',t=>{
 const root=fixture(t),bin=path.join(root,'bin');fs.mkdirSync(bin);
 const record=path.join(root,'calls.txt');
 fs.writeFileSync(path.join(bin,'npm'),'#!/bin/sh\nprintf "%s\\n" "$*" >> "$KIT_TEST_RECORD"\n',{mode:0o700});
 fs.writeFileSync(path.join(root,'.env.example'),'INTERNAL_API_URL=http://localhost:8088/api/v1\nADMIN_ORIGIN=http://localhost:8088\n');
 const env={...process.env,PATH:bin+path.delimiter+process.env.PATH,KIT_TEST_RECORD:record};delete env.NODE_TEST_CONTEXT;
 const setup=path.join(root,'scripts/setup.mjs');
 const result=node(setup,['--api','https://sandbox.example.com/api/v1'],{env});assert.equal(result.status,0,result.stderr);
 const saved=fs.readFileSync(path.join(root,'.env.local'),'utf8');assert.match(saved,/sandbox.example.com/);assert.equal(fs.readFileSync(record,'utf8').trim(),'ci');
 assert.equal(node(setup,[],{env}).status,0);assert.equal(fs.readFileSync(path.join(root,'.env.local'),'utf8'),saved);
 assert.notEqual(node(setup,['--api','https://other.example.com/api/v1'],{env}).status,0);
});
