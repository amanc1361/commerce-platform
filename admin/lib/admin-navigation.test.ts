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
