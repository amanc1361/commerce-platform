package payment

import "context"
import "strings"
import "testing"

func TestMockProvider(t *testing.T) {
	provider := Mock{BaseURL: "http://localhost:8080"}
	result, err := provider.Create(context.Background(), Request{OrderID: "order-1", IdempotencyKey: "attempt-1", AmountRial: 10000})
	if err != nil || !strings.HasPrefix(result.Authority, "mock-order1-") {
		t.Fatalf("unexpected result %#v err=%v", result, err)
	}
	repeated, err := provider.Create(context.Background(), Request{OrderID: "order-1", IdempotencyKey: "attempt-1", AmountRial: 10000})
	if err != nil || repeated.Authority != result.Authority {
		t.Fatalf("mock payment is not idempotent: %#v %#v", result, repeated)
	}
	if err = provider.Verify(context.Background(), result.Authority, 1000); err != nil {
		t.Fatal(err)
	}
}
