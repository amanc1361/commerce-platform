import {describe,expect,it} from "vitest";
import {decodeDescriptionBlocks,encodeDescriptionBlocks,structureProductDescription} from "./product-description";

describe("structureProductDescription",()=>{
  it("orders numbered Persian sections and preserves the introduction",()=>{
    const result=structureProductDescription("مقدمه محصول. ۲. باتری و مدت زمان استفاده متن باتری. ۱. طراحی و کیفیت ساخت متن طراحی.");
    expect(result.introduction).toEqual(["مقدمه محصول."]);
    expect(result.sections.map(section=>section.number)).toEqual([1,2]);
    expect(result.sections[0].title).toBe("طراحی و کیفیت ساخت");
    expect(result.sections[0].paragraphs.join(" ")).toContain("متن طراحی");
  });

  it("groups unnumbered prose without changing its wording",()=>{
    const source="جمله اول. جمله دوم. جمله سوم. جمله چهارم.";
    const result=structureProductDescription(source);
    expect(result.sections).toHaveLength(0);
    expect(result.paragraphs.join(" ")).toBe(source);
  });
});

it("round trips safe structured description blocks",()=>{
  const blocks=[
    {id:"heading-1",type:"heading" as const,text:"طراحی و کیفیت ساخت"},
    {id:"paragraph-1",type:"paragraph" as const,text:"متن معرفی محصول"},
    {id:"list-1",type:"bullets" as const,items:["سبک","کم‌صدا"]},
  ];
  expect(decodeDescriptionBlocks(encodeDescriptionBlocks(blocks))).toEqual(blocks);
});

it("does not treat arbitrary html as structured content",()=>{
  expect(decodeDescriptionBlocks('<script>alert("x")</script>')).toBeNull();
});
