import type {Category} from "./commerce";
export type CategoryNode={category:Category;children:CategoryNode[]};

/** Preserve API ordering and tolerate orphaned or cyclic legacy relationships. */
export function categoryTree(categories:readonly Category[]):CategoryNode[]{
  const nodes=new Map<string,CategoryNode>();
  for(const category of categories)if(!nodes.has(category.id))nodes.set(category.id,{category,children:[]});
  const slugs=new Map([...nodes.values()].map(node=>[node.category.slug,node.category.id]));
  const parents=new Map<string,string>();
  for(const {category} of nodes.values()){
    const parent=category.parentId||(category.parentSlug?slugs.get(category.parentSlug):undefined);
    if(parent&&parent!==category.id&&nodes.has(parent))parents.set(category.id,parent);
  }
  // Break one edge per cycle before constructing the renderable tree.
  const complete=new Set<string>();
  for(const id of nodes.keys()){
    const chain=new Set<string>();let current:string|undefined=id;
    while(current&&!complete.has(current)){
      if(chain.has(current)){parents.delete(current);break;}
      chain.add(current);current=parents.get(current);
    }
    for(const seen of chain)complete.add(seen);
  }
  const roots:CategoryNode[]=[];
  for(const [id,node] of nodes){const parent=parents.get(id);if(parent)nodes.get(parent)!.children.push(node);else roots.push(node);}
  return roots;
}
export function categoryOptions(categories:readonly Category[]){
  const result:Array<{category:Category;depth:number;label:string}>=[];
  function visit(nodes:CategoryNode[],ancestors:string[]){for(const node of nodes){
    const labels=[...ancestors,node.category.name];
    result.push({category:node.category,depth:ancestors.length,label:labels.join(" / ")});
    visit(node.children,labels);
  }}
  visit(categoryTree(categories),[]);return result;
}
export function categoryTrail(categories:readonly Category[],id:string):Category[]{
  function find(nodes:CategoryNode[],trail:Category[]):Category[]|undefined{for(const node of nodes){
    const next=[...trail,node.category];if(node.category.id===id)return next;
    const found=find(node.children,next);if(found)return found;
  }}
  return find(categoryTree(categories),[])??[];
}
