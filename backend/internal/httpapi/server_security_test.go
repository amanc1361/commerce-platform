package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestCORSPreflightAllowsWriteMethods(t *testing.T) {
	request := httptest.NewRequest(http.MethodOptions, "/api/v1/admin/orders/id/shipment", nil)
	request.Header.Set("Origin", "https://shop.example.test")
	response := httptest.NewRecorder()
	cors("https://shop.example.test", http.NotFoundHandler()).ServeHTTP(response, request)

	if response.Code != http.StatusNoContent {
		t.Fatalf("status = %d", response.Code)
	}
	methods := response.Header().Get("Access-Control-Allow-Methods")
	for _, method := range []string{http.MethodPut, http.MethodPatch, http.MethodDelete} {
		if !strings.Contains(methods, method) {
			t.Fatalf("allowed methods %q do not contain %s", methods, method)
		}
	}
}

func TestSecurityHeaders(t *testing.T) {
	request := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	response := httptest.NewRecorder()
	securityHeaders(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})).ServeHTTP(response, request)

	for _, key := range []string{"Content-Security-Policy", "Permissions-Policy", "Referrer-Policy", "X-Content-Type-Options", "X-Frame-Options"} {
		if response.Header().Get(key) == "" {
			t.Fatalf("missing %s", key)
		}
	}
}
