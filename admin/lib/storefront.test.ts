import {describe,expect,it} from "vitest";
import {categoryDirectoryStats,normalizeCatalogSort,selectFeaturedProducts,selectHeroCategories,selectStorefrontCategories} from "./storefront";
import type {Category,Product} from "./types";

const category=(overrides:Partial<Category>):Category=>({id:"1",slug:"root",name:"دسته",count:0,heroFeatured:false,...overrides});
const product=(overrides:Partial<Product>):Product=>({id:"1",slug:"product",name:"محصول",category:"دسته",image:"",price:null,available:false,type:"simple",saleStatus:"unavailable",stockStatus:"out_of_stock",purchasable:false,...overrides});

describe("storefront selectors",()=>{
  it("uses pictured roots when no featured category is configured",()=>{
    const items=[category({id:"child",parentId:"root-id",image:"/child.jpg",count:9}),category({id:"empty",slug:"empty",image:"/empty.jpg"}),category({id:"busy",slug:"busy",image:"/busy.jpg",count:4})];
    expect(selectHeroCategories(items).map(item=>item.id)).toEqual(["busy","empty"]);
  });

  it("allows an explicitly featured subcategory in the hero",()=>{
    const items=[category({id:"root",image:"/root.jpg"}),category({id:"child",parentId:"root",image:"/child.jpg",heroFeatured:true,heroPosition:1})];
    expect(selectHeroCategories(items).map(item=>item.id)).toEqual(["child"]);
  });

  it("keeps categories and products that do not have images",()=>{
    expect(selectStorefrontCategories([category({id:"empty"}),category({id:"busy",count:3})]).map(item=>item.id)).toEqual(["busy","empty"]);
    expect(selectFeaturedProducts([product({image:""})])).toHaveLength(1);
  });

  it("reports the actual directory structure",()=>{
    expect(categoryDirectoryStats([category({id:"root"}),category({id:"child",parentId:"root"})])).toEqual({rootCount:1,childCount:1});
  });

  it("normalizes legacy and unknown sort values",()=>{
    expect(normalizeCatalogSort("price-asc")).toBe("price_asc");
    expect(normalizeCatalogSort("unknown")).toBe("newest");
  });
});
