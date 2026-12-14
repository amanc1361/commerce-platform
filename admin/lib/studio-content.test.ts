import {expect,it} from "vitest";
import {readProposals} from "./studio-content";

const identity={theme:"studio",version:"1.1.0",kind:"home",id:"collection",type:"collection"};
const change={key:"text1",type:"text",before:"original",value:"new"};
const target={...identity,pageKey:"default",settings:{text1:"merchant"},fields:[{key:"text1",type:"text",label:"عنوان"}]};
const patch={...identity,format:"commerce-section-v1",changes:[change]};
it("flags merchant changes and skips already applied changes",()=>{
  expect(readProposals(JSON.stringify(patch),target)).toMatchObject([{conflict:true,current:"merchant",value:"new"}]);
  expect(readProposals(JSON.stringify(patch),{...target,settings:{text1:"new"}})).toEqual([]);
});
it("rejects wrong destination, duplicate fields, schema changes and bindings",()=>{
  for(const override of [{version:"2"},{theme:"other"},{kind:"product"},{type:"other"},{id:"other"},
    {changes:[change,change]},...[{type:"url"},{key:"constructor"},{value:"{{store.name}}"},{before:"{{store.name}}"}]
      .map(o=>({changes:[{...change,...o}]}))])
    expect(()=>readProposals(JSON.stringify({...patch,...override}),target)).toThrow();
  expect(()=>readProposals(JSON.stringify(patch),{...target,settings:{text1:"{{product.name}}"}})).toThrow();
});
it("rejects unsafe links and non-image payloads",()=>{
  for(const [type,value] of [["url","javascript:alert(1)"],["url","//host"],["image","data:image/png;base64,AAAA"]]){
    const data={...patch,changes:[{...change,type,value}]};
    expect(()=>readProposals(JSON.stringify(data),{...target,fields:[{...target.fields[0],type}]})).toThrow();
  }
});
it("accepts only whole product grid counts from one to twenty-four",()=>{
  const destination={...target,type:"product-grid",settings:{limit:"8"},fields:[{key:"limit",label:"تعداد",type:"number"}]};
  const read=(value:string)=>readProposals(JSON.stringify({...patch,type:destination.type,
    changes:[{key:"limit",type:"number",before:"12",value}]}),destination);
  expect(read("24")).toMatchObject([{value:"24",current:"8",conflict:true}]);
  for(const value of ["0","25","1.5","", "-1"])expect(()=>read(value)).toThrow();
});
it("isolates named content pages even when section ids are identical",()=>{
  const destination={...target,kind:"page",pageKey:"about"};
  const file={...patch,kind:"page"};
  expect(readProposals(JSON.stringify({...file,pageKey:"about"}),destination)).toHaveLength(1);
  expect(()=>readProposals(JSON.stringify({...file,pageKey:"help"}),destination)).toThrow();
  expect(()=>readProposals(JSON.stringify(file),destination)).toThrow();
  expect(readProposals(JSON.stringify(file),{...destination,pageKey:"default"})).toHaveLength(1);
});
it.each(["product","category","home","page"])("checks the exact %s template before reading changes",kind=>{
  const named={...target,kind,pageKey:"summer"};
  const standard={...target,kind};
  const file={...patch,kind};
  const read=(pageKey:unknown)=>readProposals(JSON.stringify({...file,pageKey}),named);
  expect(read("summer")).toHaveLength(1);
  for(const key of [undefined,null,"","default","winter","Summer",["summer"]])
    expect(()=>read(key)).toThrow(/شناسه/);
  expect(readProposals(JSON.stringify(file),standard)).toHaveLength(1);
  expect(()=>readProposals(JSON.stringify({...file,pageKey:"summer"}),standard)).toThrow();
});
