import type {Document,ThemeManifest,Template} from '@commerce/storefront-contract';
export type FieldMapping={from_section:string;from_field:string;to_section:string;to_field:string;item_map?:Record<string,string>};
export type PageDefinition={kind:Template['kind'];key:string;name:string;document:Document;section_map?:Record<string,string>;field_map?:FieldMapping[]};
export function buildPageDefinitions(manifest:ThemeManifest,pages?:Partial<Record<Template['kind'],Document>>,contentPages?:Record<string,Document>,mappings?:Record<string,{section_map?:Record<string,string>;field_map?:FieldMapping[]}>):PageDefinition[];
export function checkProject(root:string):{manifest:ThemeManifest;pages?:Partial<Record<Template['kind'],Document>>;capabilities?:Record<string,string>;pageDefinitions:PageDefinition[]};
export function definitions(manifest:ThemeManifest):Map<string,ThemeManifest['sections'][number]>;
export function validateManifest(manifest:unknown):ThemeManifest;
export function validateDocument(document:unknown,kind:string,manifest:ThemeManifest):Document;

export function bindingOptions(kind:string,type:string):Array<{key:string;label:string}>;

export function validateContentList(raw:string,kind:string,field:import("@commerce/storefront-contract").FieldDefinition):Array<Record<string,string>>;

export function safeURL(value:string):boolean;
