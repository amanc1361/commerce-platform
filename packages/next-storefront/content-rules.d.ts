import type {FieldDefinition} from "@commerce/storefront-contract";
export function bindingOptions(kind:string,type:string):Array<{key:string;label:string}>;
export function safeURL(value:string):boolean;
export function validateContentList(raw:string,kind:string,field:FieldDefinition):Array<Record<string,string>>;
export function sameContentListSources(before:string,after:string):boolean;
