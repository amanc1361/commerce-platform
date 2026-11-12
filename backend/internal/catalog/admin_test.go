package catalog

import (
	"reflect"
	"testing"
)

func TestUniqueStringsTrimsDropsEmptyAndDeduplicates(t *testing.T) {
	got := uniqueStrings([]string{" a ", "", "b", "a", " b "})
	want := []string{"a", "b"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("uniqueStrings() = %#v, want %#v", got, want)
	}
}
