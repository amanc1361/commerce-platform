package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/dysonkala/platform/backend/internal/aftersales"
	"github.com/dysonkala/platform/backend/internal/analytics"
	"github.com/dysonkala/platform/backend/internal/auth"
	"github.com/dysonkala/platform/backend/internal/catalog"
	"github.com/dysonkala/platform/backend/internal/commerce"
	"github.com/dysonkala/platform/backend/internal/importer"
	"github.com/dysonkala/platform/backend/internal/integrations"
	"github.com/dysonkala/platform/backend/internal/operations"
	"github.com/dysonkala/platform/backend/internal/promotions"
	"github.com/dysonkala/platform/backend/internal/reviews"
	"github.com/dysonkala/platform/backend/internal/storage"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

type authContextKey struct{}

type Server struct {
	repo         *catalog.Repository
	db           *pgxpool.Pool
	redis        *redis.Client
	otp          *auth.OTPService
	tokens       *auth.TokenService
	commerce     *commerce.Service
	permissions  *auth.PermissionService
	access       *auth.AccessService
	catalogAdmin *catalog.AdminService
	media        *storage.Local
	imports      *importer.Service
	integrations *integrations.Service
	operations   *operations.Service
	analytics    *analytics.Service
	promotions   *promotions.Service
	afterSales   *aftersales.Service
	reviews      *reviews.Service
	development  bool
	revealOTP    bool
	mockPayment  bool
}

func New(db *pgxpool.Pool, redisClient *redis.Client, repo *catalog.Repository, otp *auth.OTPService, tokens *auth.TokenService, commerceService *commerce.Service, media *storage.Local, imports *importer.Service, integrationService *integrations.Service, development, revealOTP, mockPayment bool) *Server {
	return &Server{repo: repo, db: db, redis: redisClient, otp: otp, tokens: tokens, commerce: commerceService, permissions: auth.NewPermissionService(db), access: auth.NewAccessService(db), catalogAdmin: catalog.NewAdminService(db), media: media, imports: imports, integrations: integrationService, operations: &operations.Service{DB: db}, analytics: &analytics.Service{DB: db}, promotions: promotions.New(db), afterSales: aftersales.New(db), reviews: reviews.New(db), development: development, revealOTP: revealOTP, mockPayment: mockPayment}
}
func (s *Server) Router(origin string) http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.RequestID, middleware.RealIP, middleware.Recoverer, middleware.Timeout(15*time.Second), securityHeaders)
	r.Get("/healthz", s.health)
	r.Get("/readyz", s.ready)
	r.Get("/media/*", s.serveMedia)
	r.Head("/media/*", s.serveMedia)
	r.Route("/api/v1", func(r chi.Router) {
		r.Get("/collections", s.collections)
		r.Get("/hero-slides", s.heroSlides)
		r.Get("/content-pages/{slug}", s.contentPage)
		r.Get("/redirects/resolve", s.resolveRedirect)
		r.Get("/products", s.products)
		r.Get("/products/{slug}", s.product)
		r.Get("/products/{slug}/reviews", s.productReviews)
		r.Get("/products/{slug}/related", s.relatedProducts)
		r.Get("/categories", s.categories)
		r.Get("/categories/{slug}/brands", s.categoryBrands)
		r.Get("/shipping-methods", s.shippingMethods)
		r.Post("/auth/otp/request", s.requestOTP)
		r.Post("/auth/otp/verify", s.verifyOTP)
		r.Post("/auth/refresh", s.refresh)
		r.Post("/auth/logout", s.logout)
		r.Group(func(r chi.Router) {
			r.Use(s.authenticate)
			r.Get("/me", s.me)
			r.Patch("/me", s.updateMe)
			r.Get("/addresses", s.addresses)
			r.Post("/addresses", s.createAddress)
			r.Delete("/addresses/{id}", s.deleteAddress)
			r.Get("/cart", s.getCart)
			r.Post("/cart/items", s.addCartItem)
			r.Patch("/cart/items/{variantID}", s.setCartItem)
			r.Delete("/cart/items/{variantID}", s.deleteCartItem)
			r.Get("/wishlist", s.wishlist)
			r.Put("/wishlist/{productID}", s.addWishlist)
			r.Delete("/wishlist/{productID}", s.deleteWishlist)
			r.Post("/orders", s.createOrder)
			r.Post("/promotions/quote", s.promotionQuote)
			r.Get("/orders", s.orders)
			r.Get("/orders/{id}", s.order)
			r.Post("/orders/{id}/payment", s.retryOrderPayment)
			r.Post("/orders/{id}/returns", s.createReturn)
			r.Get("/returns", s.customerReturns)
			r.Patch("/returns/{id}/cancel", s.cancelReturn)
			r.Get("/reviews", s.customerReviews)
			r.Put("/products/{id}/review", s.upsertReview)
		})
		r.Get("/payments/callback", s.paymentCallback)
		r.Get("/payments/mock/{authority}/complete", s.mockPaymentComplete)
		r.With(s.authenticate, s.requireAnyPermission("catalog.read", "orders.read")).Get("/admin/summary", s.adminSummary)
		r.Route("/admin", func(r chi.Router) {
			r.Use(s.authenticate)
			r.Use(s.auditAdminMutations)
			r.With(s.requireAnyPermission("catalog.read")).Get("/products", s.adminProducts)
			r.With(s.requireAnyPermission("catalog.write")).Post("/products", s.adminCreateProduct)
			r.With(s.requireAnyPermission("catalog.read")).Get("/products/{id}", s.adminProduct)
			r.With(s.requireAnyPermission("catalog.read")).Get("/products/{id}/related", s.adminRelatedProducts)
			r.With(s.requireAnyPermission("catalog.write")).Patch("/products/{id}", s.adminUpdateProductDetails)
			r.With(s.requireAnyPermission("catalog.write")).Put("/products/{id}/seo", s.adminUpdateProductSEO)
			r.With(s.requireAnyPermission("catalog.write")).Put("/products/{id}/related", s.adminSetRelatedProducts)
			r.With(s.requireAnyPermission("catalog.write")).Post("/products/{id}/variants", s.adminCreateVariant)
			r.With(s.requireAnyPermission("catalog.write")).Put("/products/{id}/attributes", s.adminSetProductAttributes)
			r.With(s.requireAnyPermission("catalog.write")).Patch("/variants/{id}", s.adminUpdateVariant)
			r.With(s.requireAnyPermission("catalog.write")).Post("/products/{id}/media", s.adminAddProductMedia)
			r.With(s.requireAnyPermission("catalog.write")).Put("/products/{id}/media/order", s.adminReorderProductMedia)
			r.With(s.requireAnyPermission("catalog.write")).Delete("/media/{id}", s.adminDeleteProductMedia)
			r.With(s.requireAnyPermission("catalog.write")).Patch("/media/{id}", s.adminUpdateProductMedia)
			r.With(s.requireAnyPermission("catalog.write")).Patch("/media/{id}/primary", s.adminSetPrimaryMedia)
			r.With(s.requireAnyPermission("catalog.read")).Get("/brands", s.adminBrands)
			r.With(s.requireAnyPermission("catalog.write")).Post("/brands", s.adminCreateBrand)
			r.With(s.requireAnyPermission("catalog.write")).Patch("/brands/{id}", s.adminUpdateBrand)
			r.With(s.requireAnyPermission("catalog.read")).Get("/categories", s.adminCategories)
			r.With(s.requireAnyPermission("catalog.write")).Post("/categories", s.adminCreateCategory)
			r.With(s.requireAnyPermission("catalog.write")).Patch("/categories/{id}", s.adminUpdateCategory)
			r.With(s.requireAnyPermission("catalog.write")).Delete("/categories/{id}", s.adminDeleteCategory)
			r.With(s.requireAnyPermission("catalog.write")).Put("/categories/{id}/attributes", s.adminSetCategoryAttributes)
			r.With(s.requireAnyPermission("catalog.read")).Get("/attributes", s.adminAttributes)
			r.With(s.requireAnyPermission("catalog.write")).Post("/attributes", s.adminCreateAttribute)
			r.With(s.requireAnyPermission("catalog.write")).Post("/attributes/{id}/options", s.adminCreateAttributeOption)
			r.With(s.requireAnyPermission("catalog.write")).Post("/media", s.uploadMedia)
			r.With(s.requireAnyPermission("imports.read")).Get("/imports", s.adminImports)
			r.With(s.requireAnyPermission("imports.write")).Post("/imports", s.adminCreateImport)
			r.With(s.requireAnyPermission("orders.read")).Get("/orders", s.adminOrders)
			r.With(s.requireAnyPermission("orders.read")).Get("/orders/{id}", s.adminOrder)
			r.With(s.requireAnyPermission("orders.write")).Patch("/orders/{id}", s.adminSetOrderStatus)
			r.With(s.requireAnyPermission("orders.write")).Put("/orders/{id}/shipment", s.adminSetShipment)
			r.With(s.requireAnyPermission("catalog.read")).Get("/inventory", s.adminInventory)
			r.With(s.requireAnyPermission("catalog.read")).Get("/inventory/{variantID}/movements", s.adminInventoryMovements)
			r.With(s.requireAnyPermission("catalog.write")).Post("/inventory/{variantID}/adjustments", s.adminAdjustInventory)
			r.With(s.requireAnyPermission("customers.read")).Get("/customers", s.adminCustomers)
			r.With(s.requireAnyPermission("users.read")).Get("/access/users", s.adminAccessUsers)
			r.With(s.requireAnyPermission("users.write")).Put("/access/users/{id}", s.adminSetUserAccess)
			r.With(s.requireAnyPermission("roles.read")).Get("/access/roles", s.adminAccessRoles)
			r.With(s.requireAnyPermission("roles.write")).Post("/access/roles", s.adminCreateRole)
			r.With(s.requireAnyPermission("roles.write")).Put("/access/roles/{id}", s.adminUpdateRole)
			r.With(s.requireAnyPermission("roles.write")).Delete("/access/roles/{id}", s.adminDeleteRole)
			r.With(s.requireAnyPermission("analytics.read")).Get("/analytics", s.adminAnalytics)
			r.With(s.requireAnyPermission("promotions.read")).Get("/promotions", s.adminPromotions)
			r.With(s.requireAnyPermission("promotions.write")).Post("/promotions", s.adminCreatePromotion)
			r.With(s.requireAnyPermission("promotions.write")).Put("/promotions/{id}", s.adminUpdatePromotion)
			r.With(s.requireAnyPermission("returns.read")).Get("/returns", s.adminReturns)
			r.With(s.requireAnyPermission("reviews.read")).Get("/reviews", s.adminReviews)
			r.With(s.requireAnyPermission("reviews.write")).Patch("/reviews/{id}", s.adminModerateReview)
			r.With(s.requireAnyPermission("returns.read")).Get("/returns/{id}", s.adminReturn)
			r.With(s.requireAnyPermission("returns.write")).Patch("/returns/{id}", s.adminTransitionReturn)
			r.With(s.requireAnyPermission("refunds.write")).Post("/returns/{id}/refunds", s.adminCreateRefund)
			r.With(s.requireAnyPermission("content.read")).Get("/content/pages", s.adminContentPages)
			r.With(s.requireAnyPermission("content.write")).Post("/content/pages", s.adminCreateContentPage)
			r.With(s.requireAnyPermission("content.write")).Put("/content/pages/{id}", s.adminUpdateContentPage)
			r.With(s.requireAnyPermission("content.read")).Get("/content/collections", s.adminCollections)
			r.With(s.requireAnyPermission("content.read")).Get("/content/hero-slides", s.adminHeroSlides)
			r.With(s.requireAnyPermission("content.write")).Post("/content/hero-slides", s.adminSaveHeroSlide)
			r.With(s.requireAnyPermission("content.write")).Put("/content/hero-slides/{id}", s.adminSaveHeroSlide)
			r.With(s.requireAnyPermission("content.write")).Delete("/content/hero-slides/{id}", s.adminDeleteHeroSlide)
			r.With(s.requireAnyPermission("content.write")).Post("/content/media", s.uploadMedia)
			r.With(s.requireAnyPermission("content.write")).Post("/content/collections", s.adminCreateCollection)
			r.With(s.requireAnyPermission("content.write")).Put("/content/collections/{id}", s.adminUpdateCollection)
			r.With(s.requireAnyPermission("content.read")).Get("/content/redirects", s.adminRedirects)
			r.With(s.requireAnyPermission("content.write")).Put("/content/redirects", s.adminUpsertRedirect)
			r.With(s.requireAnyPermission("content.write")).Delete("/content/redirects", s.adminDeleteRedirect)
			r.With(s.requireAnyPermission("settings.read")).Get("/settings/integrations", s.adminIntegrationSettings)
			r.With(s.requireAnyPermission("settings.write")).Put("/settings/integrations/{kind}", s.adminSaveIntegrationSettings)
		})
	})
	return cors(origin, r)
}

func (s *Server) health(w http.ResponseWriter, r *http.Request) {
	write(w, 200, map[string]string{"status": "ok"})
}
func (s *Server) ready(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), time.Second)
	defer cancel()
	if s.db.Ping(ctx) != nil || s.redis.Ping(ctx).Err() != nil {
		problem(w, 503, "service_unavailable", "سرویس موقتاً در دسترس نیست.")
		return
	}
	write(w, 200, map[string]string{"status": "ok"})
}
func (s *Server) products(w http.ResponseWriter, r *http.Request) {
	limit := intParam(r, "limit", 12, 1, 50)
	offset := intParam(r, "offset", 0, 0, 10000)
	filter := catalog.Filter{Query: r.URL.Query().Get("q"), Category: r.URL.Query().Get("category"), Brand: r.URL.Query().Get("brand"), Sort: r.URL.Query().Get("sort"), Available: r.URL.Query().Get("available") == "true", Limit: limit, Offset: offset}
	items, err := s.repo.Search(r.Context(), filter)
	if err != nil {
		problem(w, 500, "internal_error", "خطایی در دریافت محصولات رخ داد.")
		return
	}
	total, err := s.repo.Count(r.Context(), filter)
	if err != nil {
		problem(w, 500, "internal_error", "خطایی در شمارش محصولات رخ داد.")
		return
	}
	write(w, 200, map[string]any{"data": items, "meta": map[string]int{"limit": limit, "offset": offset, "total": total}})
}
func (s *Server) adminSummary(w http.ResponseWriter, r *http.Request) {
	var products, orders, lowStock int64
	var revenue int64
	err := s.db.QueryRow(r.Context(), `SELECT (SELECT count(*) FROM products WHERE state='active'),(SELECT count(*) FROM orders),(SELECT count(*) FROM inventory WHERE on_hand-reserved<=3),(SELECT COALESCE(sum(total_rial),0) FROM orders WHERE status IN ('paid','processing','shipped','delivered'))`).Scan(&products, &orders, &lowStock, &revenue)
	if err != nil {
		problem(w, 500, "internal_error", "دریافت آمار انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": map[string]int64{"products": products, "orders": orders, "low_stock": lowStock, "revenue_rial": revenue}})
}

func (s *Server) authenticate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if raw == "" {
			if cookie, err := r.Cookie("dysonkala_access"); err == nil {
				raw = cookie.Value
			}
		}
		claims, err := s.tokens.VerifyAccess(raw)
		if err != nil {
			problem(w, 401, "unauthorized", "برای ادامه وارد حساب شوید.")
			return
		}
		var active bool
		err = s.db.QueryRow(r.Context(), `SELECT is_active FROM users WHERE id=$1`, claims.UserID).Scan(&active)
		if errors.Is(err, pgx.ErrNoRows) || !active {
			problem(w, 401, "unauthorized", "حساب کاربری فعال نیست.")
			return
		}
		if err != nil {
			problem(w, 500, "internal_error", "بررسی دسترسی انجام نشد.")
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), authContextKey{}, claims)))
	})
}

func (s *Server) requireAnyPermission(permissions ...string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			claims, ok := r.Context().Value(authContextKey{}).(auth.Claims)
			if !ok {
				problem(w, 401, "unauthorized", "برای ادامه وارد حساب شوید.")
				return
			}
			allowed, err := s.permissions.HasAny(r.Context(), claims.UserID, permissions...)
			if err != nil {
				problem(w, 500, "internal_error", "بررسی دسترسی انجام نشد.")
				return
			}
			if !allowed {
				problem(w, 403, "forbidden", "دسترسی کافی ندارید.")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func (s *Server) requestOTP(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Phone string `json:"phone"`
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&body) != nil {
		problem(w, 400, "invalid_request", "شماره موبایل معتبر نیست.")
		return
	}
	phone, err := auth.NormalizeIranianMobile(body.Phone)
	if err != nil {
		problem(w, 422, "invalid_phone", "شماره موبایل ایرانی را درست وارد کنید.")
		return
	}
	code, err := s.otp.Request(r.Context(), phone)
	if errors.Is(err, auth.ErrRateLimited) {
		problem(w, 429, "rate_limited", "برای ارسال دوباره کمی صبر کنید.")
		return
	}
	if err != nil {
		problem(w, 500, "sms_failed", "ارسال کد انجام نشد.")
		return
	}
	response := map[string]any{"ok": true, "expires_in": 120, "resend_after": 60}
	if s.revealOTP {
		response["development_code"] = code
	}
	write(w, 202, response)
}
func (s *Server) verifyOTP(w http.ResponseWriter, r *http.Request) {
	var body struct{ Phone, Code string }
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&body) != nil {
		problem(w, 400, "invalid_request", "اطلاعات واردشده معتبر نیست.")
		return
	}
	phone, err := auth.NormalizeIranianMobile(body.Phone)
	if err != nil || len(body.Code) != 6 {
		problem(w, 422, "invalid_code", "کد واردشده معتبر نیست.")
		return
	}
	if err = s.otp.Verify(r.Context(), phone, body.Code); err != nil {
		problem(w, 401, "invalid_code", "کد نادرست یا منقضی شده است.")
		return
	}
	var userID, role string
	tx, txErr := s.db.Begin(r.Context())
	if txErr != nil {
		problem(w, 500, "internal_error", "ورود انجام نشد.")
		return
	}
	defer tx.Rollback(r.Context())
	err = tx.QueryRow(r.Context(), `INSERT INTO users(phone,phone_verified_at) VALUES($1,now()) ON CONFLICT(phone) DO UPDATE SET phone_verified_at=COALESCE(users.phone_verified_at,now()),updated_at=now() RETURNING id::text`, phone).Scan(&userID)
	if err == nil {
		_, err = tx.Exec(r.Context(), `INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code='customer' ON CONFLICT DO NOTHING`, userID)
	}
	if err == nil {
		err = tx.QueryRow(r.Context(), `SELECT COALESCE((SELECT r.code FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=$1 ORDER BY CASE r.code WHEN 'administrator' THEN 1 WHEN 'catalog_manager' THEN 2 WHEN 'order_manager' THEN 3 ELSE 4 END LIMIT 1),'customer')`, userID).Scan(&role)
	}
	if err != nil {
		problem(w, 500, "internal_error", "ورود انجام نشد.")
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		problem(w, 500, "internal_error", "ورود انجام نشد.")
		return
	}
	access, refresh, err := s.tokens.Pair(userID, role)
	if err != nil {
		problem(w, 500, "internal_error", "ورود انجام نشد.")
		return
	}
	if _, err = s.db.Exec(r.Context(), `INSERT INTO user_sessions(user_id,refresh_token_hash,expires_at,user_agent) VALUES($1,$2,now()+interval '30 days',$3)`, userID, auth.HashToken(refresh), r.UserAgent()); err != nil {
		problem(w, 500, "internal_error", "ورود انجام نشد.")
		return
	}
	s.setSessionCookies(w, access, refresh)
	write(w, 200, map[string]any{"access_token": access, "token_type": "Bearer", "expires_in": 900})
}
func (s *Server) refresh(w http.ResponseWriter, r *http.Request) {
	cookie, err := r.Cookie("dysonkala_refresh")
	if err != nil {
		problem(w, 401, "unauthorized", "نشست معتبر نیست.")
		return
	}
	claims, err := s.tokens.VerifyRefresh(cookie.Value)
	if err != nil {
		problem(w, 401, "unauthorized", "نشست معتبر نیست.")
		return
	}
	tag, err := s.db.Exec(r.Context(), `UPDATE user_sessions SET revoked_at=now() WHERE refresh_token_hash=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>now()`, auth.HashToken(cookie.Value), claims.UserID)
	if err != nil || tag.RowsAffected() != 1 {
		problem(w, 401, "unauthorized", "نشست معتبر نیست.")
		return
	}
	access, refresh, err := s.tokens.Pair(claims.UserID, claims.Role)
	if err != nil {
		problem(w, 500, "internal_error", "تمدید نشست انجام نشد.")
		return
	}
	if _, err = s.db.Exec(r.Context(), `INSERT INTO user_sessions(user_id,refresh_token_hash,expires_at,user_agent) VALUES($1,$2,now()+interval '30 days',$3)`, claims.UserID, auth.HashToken(refresh), r.UserAgent()); err != nil {
		problem(w, 500, "internal_error", "تمدید نشست انجام نشد.")
		return
	}
	s.setSessionCookies(w, access, refresh)
	write(w, 200, map[string]any{"access_token": access, "token_type": "Bearer", "expires_in": 900})
}
func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	if cookie, err := r.Cookie("dysonkala_refresh"); err == nil {
		_, _ = s.db.Exec(r.Context(), `UPDATE user_sessions SET revoked_at=now() WHERE refresh_token_hash=$1 AND revoked_at IS NULL`, auth.HashToken(cookie.Value))
	}
	http.SetCookie(w, &http.Cookie{Name: "dysonkala_refresh", Value: "", Path: "/api/v1/auth", HttpOnly: true, Secure: !s.development, SameSite: http.SameSiteStrictMode, MaxAge: -1})
	http.SetCookie(w, &http.Cookie{Name: "dysonkala_access", Value: "", Path: "/", HttpOnly: true, Secure: !s.development, SameSite: http.SameSiteStrictMode, MaxAge: -1})
	w.WriteHeader(http.StatusNoContent)
}
func (s *Server) setSessionCookies(w http.ResponseWriter, access, refresh string) {
	http.SetCookie(w, &http.Cookie{Name: "dysonkala_refresh", Value: refresh, Path: "/api/v1/auth", HttpOnly: true, Secure: !s.development, SameSite: http.SameSiteStrictMode, MaxAge: 2592000})
	http.SetCookie(w, &http.Cookie{Name: "dysonkala_access", Value: access, Path: "/", HttpOnly: true, Secure: !s.development, SameSite: http.SameSiteStrictMode, MaxAge: 900})
}
func intParam(r *http.Request, key string, fallback, min, max int) int {
	value, err := strconv.Atoi(r.URL.Query().Get(key))
	if err != nil {
		return fallback
	}
	if value < min {
		return min
	}
	if value > max {
		return max
	}
	return value
}
func write(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func problem(w http.ResponseWriter, status int, code, message string) {
	write(w, status, map[string]any{"error": map[string]string{"code": code, "message": message}})
}
func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
		w.Header().Set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
		next.ServeHTTP(w, r)
	})
}
func cors(origin string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Origin") == origin {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Credentials", "true")
		}
		if r.Method == http.MethodOptions {
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, Idempotency-Key")
			w.Header().Set("Access-Control-Allow-Methods", "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Max-Age", "600")
			w.WriteHeader(204)
			return
		}
		next.ServeHTTP(w, r)
	})
}
