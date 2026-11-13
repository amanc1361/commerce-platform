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
