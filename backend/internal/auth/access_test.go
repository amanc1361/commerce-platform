package auth

import "testing"

func TestAccessHelpers(t *testing.T) {
	values := uniqueAccessValues([]string{" customer ", "administrator", "customer", ""})
	if len(values) != 2 || values[0] != "customer" || values[1] != "administrator" {
		t.Fatalf("unexpected normalized values: %#v", values)
	}
	for _, code := range []string{"administrator", "catalog_manager", "order_manager", "customer"} {
		if !isBuiltInRole(code) {
			t.Fatalf("expected built-in role %q", code)
		}
	}
	if isBuiltInRole("support") || !roleCodePattern.MatchString("support_agent") || roleCodePattern.MatchString("Bad Role") {
		t.Fatal("role code validation is incorrect")
	}
}
