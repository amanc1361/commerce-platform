package promotions

import (
	"testing"
	"time"
)

func TestNormalizeCode(t *testing.T) {
	if actual := NormalizeCode("  autumn-26 "); actual != "AUTUMN-26" {
		t.Fatalf("NormalizeCode() = %q", actual)
	}
}

func TestValidate(t *testing.T) {
	now := time.Now()
	valid := Promotion{Code: "SAVE10", Name: "Ten percent", Kind: "percent", Value: "10", StartsAt: now, EndsAt: now.Add(time.Hour)}
	if err := Validate(valid); err != nil {
		t.Fatalf("valid promotion rejected: %v", err)
	}
	invalid := valid
	invalid.Value = "101"
	if err := Validate(invalid); err == nil {
		t.Fatal("percent above 100 was accepted")
	}
	invalid = valid
	invalid.Code = "x"
	if err := Validate(invalid); err == nil {
		t.Fatal("short code was accepted")
	}
}
