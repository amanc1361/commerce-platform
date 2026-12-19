import type {Context,Document} from '@commerce/storefront-contract';
import type {CompiledContentTree,ContentTreeNode} from './content-tree-schema.mjs';
import {readComponentProp} from './component-content';
import {attachedData} from './attached';
export type {CompiledContentTree,ContentTreeNode} from './content-tree-schema.mjs';

export function readContentTree<T=Record<string,unknown>>(definition:CompiledContentTree,document:Document,context:Context):T{
 if(definition.format!=='commerce-content-tree-v1')throw Error('Invalid content tree');
 const sections=new Map(document.sections.map(section=>[section.id,section]));
 function read(node:ContentTreeNode):unknown{
  switch(node.type){
   case 'value':return node.value;
   case 'source':return node.map?attachedData(context,node.source,node.map):context[node.source];
   case 'object':return Object.fromEntries(Object.entries(node.entries).map(([key,value])=>[key,read(value)]));
   case 'array':return node.items.map(read);
   case 'field':{
    const section=sections.get(node.section);
    if(!section||section.hidden)return node.field.type==='list'?[]:node.field.type==='checkbox'?false:node.field.type==='number'?undefined:'';
    return readComponentProp(section,context,node.field,definition.kind,node.fallback);
   }
  }
 }
 return read(definition.tree) as T;
}
/** Put these on the actual text/image/control, including fields in auxiliary
 * sections, so the existing preview inspector selects the correct admin form. */
export function contentTreeAttributes(definition:CompiledContentTree,path:readonly (string|number)[],row?:{id:string;field:string}):Record<string,string>{
 let node=definition.tree;
 for(const part of path){
  if(node.type==='object'&&typeof part==='string'&&Object.hasOwn(node.entries,part))node=node.entries[part];
  else if(node.type==='array'){
   const index=typeof part==='number'&&Number.isInteger(part)?part:typeof part==='string'?node.ids.indexOf(part):-1;
   if(index<0||!node.items[index])throw Error('Unknown content branch');node=node.items[index];
  }
  else throw Error('Unknown content tree path');
 }
 if(node.type!=='field')throw Error('Content marker must target an editable field');
 if(row){
  if(node.field.type!=='list'||!node.field.item_fields?.some(field=>field.key===row.field))throw Error('Unknown list column');
  return {'data-section-id':node.section,'data-commerce-field':node.field.key,'data-commerce-list':node.field.key,'data-commerce-row':row.id,'data-commerce-item-field':row.field};
 }
 return {'data-section-id':node.section,'data-commerce-field':node.field.key};
}
