import {describe,it,expect} from "vitest";
import {prepareCatalogSheet} from "./catalog-sheet";

describe("catalog spreadsheet mapping",()=>{
  it("retains optional filterable color and size with precise rial amounts",()=>{
    const result=prepareCatalogSheet("نام\tکد\tقیمت\tموجودی\tگروه\tمدل\tرنگ\tسایز\nکفش\tA-01\t۲۵۰۰٫۱\t۳\tSHOE\tقرمز کوچک\tقرمز\tS",10,[0,1,2,3,4,5,6,7],true);
    expect(result.error).toBeUndefined();
    expect(result.products?.[0].variants[0]).toMatchObject({sku:"A-01",price_rial:25001,on_hand:3,color:"قرمز",size:"S"});
  });
  it("allows missing optional columns and rejects duplicate column mappings",()=>{
    const table="نام\tکد\tقیمت\tموجودی\nمحصول\tA-01\t۱۲٫۳\t۰";
    expect(prepareCatalogSheet(table,10,[0,1,2,3,-1,-1,-1,-1]).products?.[0].variants[0].price_rial).toBe(123);
    expect(prepareCatalogSheet(table,10,[0,1,2,3,-1,-1,1,-1]).error).toBeTruthy();
  });
  it("rejects duplicate SKUs and malformed optional labels before upload",()=>{
    expect(prepareCatalogSheet("نام\tکد\tقیمت\tموجودی\nA\tSKU\t1\t1\nB\tSKU\t2\t2",1,[0,1,2,3]).error).toContain("تکراری");
    expect(prepareCatalogSheet("نام\tکد\tقیمت\tموجودی\tرنگ\nA\tSKU\t1\t1\t"+"a".repeat(81),1,[0,1,2,3,-1,-1,4,-1]).error).toContain("۸۰");
  });
});
