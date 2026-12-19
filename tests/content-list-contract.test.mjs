import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validateContentList,sameContentListSources} from '../packages/next-storefront/content-rules.mjs';
const corpus=JSON.parse(fs.readFileSync(new URL('../contracts/content-list-cases.json',import.meta.url)));
for(const sample of corpus.validation)test('shared list contract: '+sample.name,()=>{
  if(sample.valid)assert.doesNotThrow(()=>validateContentList(sample.raw.replace("$REPEAT",(sample.token??"").repeat(sample.repeat??0)),sample.kind,corpus.field));
  else assert.throws(()=>validateContentList(sample.raw.replace("$REPEAT",(sample.token??"").repeat(sample.repeat??0)),sample.kind,corpus.field));
});
for(const sample of corpus.sources)test('shared binding contract: '+sample.name,()=>{
  assert.equal(sameContentListSources(sample.before,sample.after),sample.valid);
});
