import type {FieldDefinition,Template,Context} from '@commerce/storefront-contract';
export type ContentTreeNode=
 |{type:'field';path:Array<string|number>;section:string;field:FieldDefinition;fallback:unknown}
 |{type:'object';entries:Record<string,ContentTreeNode>}
 |{type:'array';ids:string[];items:ContentTreeNode[]}
 |{type:'source';source:keyof Context;map?:Record<string,string>}
 |{type:'value';value:string|number|boolean|null};
export type CompiledContentTree={format:'commerce-content-tree-v1';id:string;label:string;kind:Template['kind'];tree:ContentTreeNode;sections:Array<{id:string;type:string;label:string;fields:FieldDefinition[];settings:Record<string,string>;data?:'products'}>};
export function compileContentTree(input:{id:string;label:string;kind:Template['kind'];props:Record<string,unknown>}):CompiledContentTree;
