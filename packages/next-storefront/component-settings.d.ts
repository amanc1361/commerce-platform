import type {FieldDefinition,Template} from '@commerce/storefront-contract';
export function validateComponentField(field:FieldDefinition,child?:boolean):FieldDefinition;
export function validateComponentSetting(field:FieldDefinition,raw:string,kind:Template['kind']):string;
export function encodeComponentSetting(field:FieldDefinition,input:unknown,kind:Template['kind']):string;
