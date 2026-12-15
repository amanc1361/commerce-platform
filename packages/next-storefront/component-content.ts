import {value,safeURL,type FieldDefinition,type Section,type Context,type Template} from '@commerce/storefront-contract';
import {readContentList} from './content';
import {validateComponentSetting} from './component-settings.mjs';

/** Feed declared admin settings into the original component's props. Keep its
 * animation, event handlers and presentation in the designer's component. */
export function readComponentProp<T>(section:Section,context:Context,field:FieldDefinition,kind:Template['kind'],fallback:T):T{
 if(!Object.hasOwn(section.settings,field.key))return fallback;
 const raw=validateComponentSetting(field,section.settings[field.key],kind);
 if(field.type==='list')return readContentList(section,field.key,field,kind,context).map(row=>({
  id:row.id,...Object.fromEntries((field.item_fields??[]).map(child=>[child.key,child.type==='checkbox'?row[child.key]==='true':child.type==='number'?(row[child.key]===''?undefined:Number(row[child.key])):row[child.key]]))
 })) as unknown as T;
 const resolved=value(raw,context);
 const result=field.type==='checkbox'?resolved==='true':field.type==='number'?(resolved===''?undefined:Number(resolved)):field.type==='image'||field.type==='url'?safeURL(resolved):resolved;
 return result as T;
}
