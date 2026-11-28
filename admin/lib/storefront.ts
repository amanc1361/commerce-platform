import type {Category,Product} from "./types";

export const catalogSortValues=["newest","relevance","price_asc","price_desc","name"] as const;
export type CatalogSort=(typeof catalogSortValues)[number];

export function normalizeCatalogSort(value:string|undefined):CatalogSort{
  if(value==="price-asc")return "price_asc";
  if(value==="price-desc")return "price_desc";
  if(value==="new")return "newest";
  return catalogSortValues.includes(value as CatalogSort)?value as CatalogSort:"newest";
}

function rankedRoots(categories:Category[]){
  return categories.filter(category=>!category.parentId).sort((a,b)=>{
    const activeDifference=Number(b.count>0)-Number(a.count>0);
    return activeDifference||b.count-a.count||a.name.localeCompare(b.name,"fa");
  });
}

export function selectHeroCategories(categories:Category[],limit=6){
  const featured=categories.filter(category=>category.heroFeatured&&Boolean(category.image)).sort((a,b)=>(a.heroPosition??99)-(b.heroPosition??99));
  const fallback=rankedRoots(categories).filter(category=>Boolean(category.image));
  return (featured.length?featured:fallback).slice(0,limit);
}

export function selectStorefrontCategories(categories:Category[],limit=10){
  return rankedRoots(categories).slice(0,limit);
}

export function selectFeaturedProducts(products:Product[],limit=4){
  return products.slice(0,limit);
}

export function categoryDirectoryStats(categories:Category[]){
  return {
    rootCount:categories.filter(category=>!category.parentId).length,
    childCount:categories.filter(category=>Boolean(category.parentId)).length,
  };
}
