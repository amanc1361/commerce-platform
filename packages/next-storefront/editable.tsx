import type {ComponentPropsWithoutRef} from "react";
import {safeURL, value, type Context, type Section} from "@commerce/storefront-contract";

type Binding = {section:Section; context:Context; field:string};
type TextTag = "h1"|"h2"|"h3"|"h4"|"h5"|"h6"|"p"|"span"|"strong"|"small"|"em"|"b"|"li";

export function EditableText({section,context,field,as:Tag="span",...props}:
 Binding & {as?:TextTag} & Omit<ComponentPropsWithoutRef<"span">,"children"|"dangerouslySetInnerHTML">) {
 return <Tag {...props} data-commerce-field={field}>{value(section.settings[field],context)}</Tag>;
}

export function EditableImage({section,context,field,altField,alt="",...props}:
 Binding & {altField?:string} & Omit<ComponentPropsWithoutRef<"img">,"src"|"srcSet"|"children">) {
 const src=safeURL(value(section.settings[field],context));
 if(!src)return null;
 return <img {...props} data-commerce-field={field} src={src} alt={altField?value(section.settings[altField],context):alt}/>;
}

export function EditableLink({section,context,field,...props}:
 Binding & Omit<ComponentPropsWithoutRef<"a">,"href">) {
 const href=safeURL(value(section.settings[field],context));
 return <a {...props} data-commerce-field={field} href={href||undefined}/>;
}

export function editableBackground(section:Section,context:Context,field:string) {
 const src=safeURL(value(section.settings[field],context));
 if(!src||/[\u0000-\u001f\u007f]/.test(src))return "none";
 // Keep the entire value inside a single quoted CSS URL.
 return 'url("'+src.replaceAll('"',"%22")+'")';
}

// A single URL per source lets the editor replace one breakpoint independently.
export function EditableSource({section,context,field,...props}:
 Binding & Omit<ComponentPropsWithoutRef<"source">,"src"|"srcSet"|"children">) {
 const src=safeURL(value(section.settings[field],context));
 if(!src||/[\s,]/.test(src))return null;
 return <source {...props} data-commerce-field={field} srcSet={src}/>;
}
