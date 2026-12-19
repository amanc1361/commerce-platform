import Link from "next/link";
import {categoryTree,type CategoryNode} from "@commerce/storefront-contract/categories";
import type {Category} from "@/lib/types";

function Branch({node}:{node:CategoryNode}){
  const {category,children}=node,href=`/category/${encodeURIComponent(category.slug)}`;
  return <li>{children.length?<details><summary>{category.name}</summary><ul>
    <li><Link href={href}>همهٔ {category.name}</Link></li>
    {children.map(child=><Branch key={child.category.id} node={child}/>)}
  </ul></details>:<Link href={href}>{category.name}</Link>}</li>;
}
export function CategoryNavigation({categories}:{categories:Category[]}){
  const roots=categoryTree(categories);if(!roots.length)return null;
  return <nav className="commerce-category-navigation" aria-label="دسته‌ها و زیردسته‌های محصولات"><ul>
    {roots.map(node=><Branch key={node.category.id} node={node}/>)}
  </ul></nav>;
}
