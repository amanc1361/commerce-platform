import {describe,it,expect} from "vitest";
import {adminNavigation,adminReturnPath,allowedSections,groups} from "./admin-navigation";

describe("admin navigation",()=>{
  it("places each canonical destination exactly once",()=>{
    expect(groups.flatMap(group=>group.keys).sort()).toEqual(Object.keys(adminNavigation).filter(key=>key!=="content").sort());
  });
  for(const [permission,first] of Object.entries({
    analytics:"dashboard",catalog:"products",orders:"orders",content:"theme-content",settings:"store",
    promotions:"promotions",reviews:"reviews",imports:"imports",customers:"customers",returns:"returns",users:"history",roles:"history"
  }))it(permission+" landing",()=>{
    const sections=allowedSections([permission+".read"]);
    expect(sections[0]).toBe(first);
    expect(sections).toContain("history");
    expect(sections.includes("access")).toBe(false);
    expect(sections.includes("seo")).toBe(["content","catalog"].includes(permission));
  });
  it("requires both access permissions and preserves the empty state",()=>{
    expect(allowedSections(["users.read","roles.read"])).toEqual(["access","history"]);
    expect(allowedSections([])).toEqual([]);
  });
  it("keeps known admin deep links through login",()=>{
    expect(adminReturnPath("/admin/content?area=pages&entry=about&next=external")).toBe("/admin/content?area=pages&entry=about");
    for(const path of ["/admin/unknown","//example.org","/admin/../account","/admin-login",undefined])expect(adminReturnPath(path)).toBe("/admin");
  });
});

import {adminTasks,productArea} from "./admin-navigation";
describe("seller tasks",()=>{
  it("limits product changes to editors and matches Persian and Arabic spelling",()=>{
    expect(adminTasks(["catalog.read"],"ثبت کالا")).toEqual([]);
    expect(adminTasks(["catalog.read","catalog.write"],"ثبت كالا")[0].href).toBe("/admin/products?area=create");
    expect(adminTasks(["catalog.read","catalog.write"],"دسته بندی")[0].href).toBe("/admin/products?area=categories");
    expect(productArea("unknown")).toBeUndefined();
  });
  it("only exposes available tools and valid return paths",()=>{
    expect(adminTasks(["content.read"],"لوگو")).toHaveLength(0);
    expect(adminTasks(["settings.read"],"لوگو")[0].href).toBe("/admin/store?area=images");
    const tasks=adminTasks(["settings.read","content.read","catalog.read","catalog.write","orders.read","analytics.read"],"");
    for(const task of tasks)expect(adminReturnPath(task.href)).toBe(task.href);
    expect(new Set(tasks.map(t=>t.href)).size).toBe(tasks.length);
  });
});
