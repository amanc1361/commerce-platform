package payment

import "context"
import "testing"

func TestMockProvider(t *testing.T) {
	provider := Mock{BaseURL: "http://localhost:8080"}
	result, err := provider.Create(context.Background(), Request{OrderID: "order-1", AmountRial: 10000})
	if err != nil || result.Authority != "mock-order1" {
		t.Fatalf("unexpected result %#v err=%v", result, err)
	}
	if err = provider.Verify(context.Background(), result.Authority, 1000); err != nil {
		t.Fatal(err)
	}
}
