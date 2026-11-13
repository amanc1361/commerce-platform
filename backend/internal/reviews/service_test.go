package reviews

import "testing"

func TestNormalizeInput(t *testing.T) {
	valid, err := normalizeInput(Input{Rating: 5, Title: "  خوب  ", Body: "  کیفیت بسیار خوبی دارد  "})
	if err != nil || valid.Title != "خوب" || valid.Body != "کیفیت بسیار خوبی دارد" {
		t.Fatalf("valid input: %+v %v", valid, err)
	}
	for _, input := range []Input{{Rating: 0, Body: "متن به اندازه کافی بلند است"}, {Rating: 6, Body: "متن به اندازه کافی بلند است"}, {Rating: 4, Body: "کوتاه"}} {
		if _, err = normalizeInput(input); err != ErrInvalid {
			t.Fatalf("expected invalid input for %+v, got %v", input, err)
		}
	}
}
