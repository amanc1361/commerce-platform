package importer

import (
	"strings"
	"testing"
)

func TestParseJSONFlattensInDependencyOrder(t *testing.T) {
	input := `{"schema_version":1,"brands":[{"external_id":"b1","slug":"sample","name":"نمونه"}],"categories":[{"external_id":"c1","slug":"appliances","name":"لوازم"}],"attributes":[{"external_id":"a1","code":"color","name":"رنگ","data_type":"option","is_variant_axis":true,"options":[{"external_id":"o1","label":"مشکی","value":"black"}]}],"products":[{"external_id":"p1","slug":"sample-product","name":"محصول نمونه","brand_external_id":"b1","primary_category_external_id":"c1","state":"draft","variants":[{"sku":"SAMPLE-1","title":"مشکی","price_rial":1000,"on_hand":2,"options":{"color":"black"}}]}]}`
	records, issues, err := ParseJSON(strings.NewReader(input))
	if err != nil || len(issues) != 0 {
		t.Fatalf("unexpected parse result: issues=%v err=%v", issues, err)
	}
	want := []string{"brands", "categories", "attributes", "attribute_options", "products", "variants", "prices", "inventory"}
	if len(records) != len(want) {
		t.Fatalf("got %d records, want %d", len(records), len(want))
	}
	for index := range want {
		if records[index].Domain != want[index] {
			t.Fatalf("record %d domain=%q, want %q", index, records[index].Domain, want[index])
		}
	}
}

func TestParseJSONRejectsUnknownVersion(t *testing.T) {
	_, issues, err := ParseJSON(strings.NewReader(`{"schema_version":2}`))
	if err != nil || len(issues) != 1 || issues[0].Field != "schema_version" {
		t.Fatalf("unexpected result: issues=%v err=%v", issues, err)
	}
}

func TestParseJSONRejectsTrailingContent(t *testing.T) {
	_, _, err := ParseJSON(strings.NewReader(`{"schema_version":1} {}`))
	if err == nil {
		t.Fatal("expected trailing JSON content to fail")
	}
}

func TestParseCSVHandlesBOMAndReportsColumns(t *testing.T) {
	records, issues, err := ParseCSV("brands", strings.NewReader("\ufeffexternal_id,slug,name,ignored\nb1,sample,نمونه,x\n"))
	if err != nil || len(records) != 1 || len(issues) != 1 || issues[0].Level != "warning" {
		t.Fatalf("unexpected result: records=%v issues=%v err=%v", records, issues, err)
	}
}

func TestParseCSVRequiresHeaders(t *testing.T) {
	records, issues, err := ParseCSV("prices", strings.NewReader("sku\nSAMPLE-1\n"))
	if err != nil || records != nil || !hasErrors(issues) {
		t.Fatalf("expected validation issue: records=%v issues=%v err=%v", records, issues, err)
	}
}

func TestDraftSpreadsheet(t *testing.T) {
	input := `{"schema_version":2,"create_only":true,"products":[{"external_id":"a","slug":"item-a","name":"کفش","state":"draft","variants":[{"sku":"A","title":"کفش","price_rial":25000,"on_hand":2}]}]}`
	rows, issues, err := ParseJSON(strings.NewReader(input))
	if err != nil || len(issues) != 0 || len(rows) != 4 {
		t.Fatalf("%v %v %v", rows, issues, err)
	}
	for _, r := range rows {
		if r.Values["create_only"] != "true" {
			t.Fatal(r)
		}
	}
	for _, bad := range []string{strings.Replace(input, "draft", "active", 1), strings.Replace(input, "2,", "1,", 1)} {
		if _, issues, err := ParseJSON(strings.NewReader(bad)); err == nil && len(issues) == 0 {
			t.Fatal("accepted invalid import")
		}
	}
}

func TestSheetModelRows(t *testing.T) {
	input := `{"schema_version":2,"create_only":true,"products":[{"external_id":"sh","state":"draft","variants":[{"sheet_row":3,"sku":"A","title":"قرمز","price_rial":20},{"sheet_row":6,"sku":"B","title":"آبی","price_rial":30}]}]}`
	rows, issues, err := ParseJSON(strings.NewReader(input))
	if err != nil || len(issues) != 0 || len(rows) != 7 {
		t.Fatalf("%v %v %v", rows, issues, err)
	}
	for _, r := range rows {
		want := 3
		if r.Values["sku"] == "B" {
			want = 6
		}
		if r.Row != want {
			t.Fatal(r)
		}
	}
	for _, bad := range []string{strings.Replace(input, "آبی", "قرمز", 1), strings.Replace(input, `"B"`, `"a"`, 1)} {
		if _, _, err := ParseJSON(strings.NewReader(bad)); err == nil {
			t.Fatal("duplicate accepted")
		}
	}
}
