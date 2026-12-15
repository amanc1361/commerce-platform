import assert from "node:assert/strict";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
const kit=resolve(process.argv[2]);
const {transferPlan}=await import(pathToFileURL(resolve(kit,"scripts/transfer.mjs")));
const manifest={id:"store",version:"1.0.0",label:"Shop",contract_version:1,inherits:"commerce:v1",sections:[
 {type:"gallery",fields:[],blocks:true,block_images:true,label:"Offers"}
]};
const section={type:"gallery",id:"offers",settings:{},blocks:[{id:"summer",title:"Sale",text:"",image:"/summer.png",href:"/sale"}]};
const original={version:1,theme:"store",theme_version:"1.0.0",seo:{title:"",description:""},sections:[section]};
const document={...original,sections:[{id:"help",type:"faq",settings:{}},{...section,id:"newOffers",blocks:[]}]};
const args={kind:"home",previous:{manifest,document:original},manifest,document};
const {rows}=transferPlan(args);
assert.equal(rows.length,1);
assert.equal(rows[0].suggest,"blocks:newOffers");
const choose=to=>transferPlan({...args,choices:[{from:rows[0].id,to}]});
assert.throws(()=>choose("blocks:help"));
assert.deepEqual(choose(rows[0].suggest),{section_map:{offers:"newOffers"}});
for(const patch of [{image:""},{image:"//example.org"},{href:"javascript:void(0)"}]){
 const invalid=structuredClone(args);
 Object.assign(invalid.previous.document.sections[0].blocks[0],patch);
 assert.throws(()=>transferPlan(invalid),/Invalid slide/);
}
console.log("Passed slide transfer and link validation");
