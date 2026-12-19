package httpapi

import (
	"net/http"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/go-chi/chi/v5/middleware"
)

var purchaseDownloadPath = regexp.MustCompile(`^/api/v1/purchases/[0-9a-fA-F-]{36}/downloads/[0-9a-fA-F-]{36}$`)

func restoreReadOnlyEnabled() bool { return os.Getenv("COMMERCE_RESTORE_READ_ONLY") == "1" }

func requestTimeout(next http.Handler) http.Handler {
	standard := middleware.Timeout(15 * time.Second)(next)
	stream := middleware.Timeout(30 * time.Minute)(next)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if (r.Method == http.MethodGet || r.Method == http.MethodHead) && purchaseDownloadPath.MatchString(r.URL.Path) {
			stream.ServeHTTP(w, r)
			return
		}
		standard.ServeHTTP(w, r)
	})
}

func restoreReadOnly(next http.Handler) http.Handler {
	if !restoreReadOnlyEnabled() {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		allowed := r.URL.Path == "/healthz" || r.URL.Path == "/readyz"
		for _, prefix := range []string{"/media/", "/api/v1/products", "/api/v1/categories", "/api/v1/store-profile", "/api/v1/collections", "/api/v1/hero-slides", "/api/v1/content-pages/", "/api/v1/catalog/sitemap", "/api/v1/storefront/revision", "/api/v1/storefront/templates/resolve", "/api/v1/storefront/themes/", "/api/v1/storefront/pages", "/api/v1/storefront/index-policy"} {
			if r.URL.Path == prefix || strings.HasPrefix(r.URL.Path, strings.TrimSuffix(prefix, "/")+"/") {
				allowed = true
			}
		}
		w.Header().Set("X-Commerce-Restore-Mode", "read-only")
		if !allowed || (r.Method != http.MethodGet && r.Method != http.MethodHead) {
			problem(w, http.StatusServiceUnavailable, "restore_read_only", "نسخهٔ بازیابی‌شده هنوز برای عملیات فروش فعال نشده است.")
			return
		}
		next.ServeHTTP(w, r)
	})
}
