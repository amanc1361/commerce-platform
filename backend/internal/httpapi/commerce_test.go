package httpapi

import (
	"net/http/httptest"
	"testing"
)

func TestPaymentResultURLUsesConfiguredAppOrigin(t *testing.T) {
	result := paymentResultURL("https://shop.example/", "order id", "success")
	if result != "https://shop.example/payment-result?order=order+id&status=success" {
		t.Fatalf("unexpected result URL: %s", result)
	}
}

func TestWantsJSON(t *testing.T) {
	request := httptest.NewRequest("GET", "/callback", nil)
	request.Header.Set("Accept", "application/json; charset=utf-8")
	if !wantsJSON(request) {
		t.Fatal("application/json accept header was ignored")
	}
	request = httptest.NewRequest("GET", "/callback?format=json", nil)
	if !wantsJSON(request) {
		t.Fatal("explicit JSON format was ignored")
	}
}
