package analytics

import (
	"testing"
	"time"
)

func TestNormalizeDays(t *testing.T) {
	for input, expected := range map[int]int{0: 7, 6: 7, 7: 7, 30: 30, 90: 90, 100: 90} {
		if actual := NormalizeDays(input); actual != expected {
			t.Fatalf("NormalizeDays(%d) = %d, want %d", input, actual, expected)
		}
	}
}

func TestTehranDay(t *testing.T) {
	instant := time.Date(2026, time.November, 12, 21, 30, 0, 0, time.UTC)
	if actual := TehranDay(instant); actual != "2026-11-13" {
		t.Fatalf("TehranDay() = %s, want 2026-11-13", actual)
	}
}
