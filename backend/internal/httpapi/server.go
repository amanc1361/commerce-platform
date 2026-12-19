package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"commerce-platform/backend/internal/aftersales"
	"commerce-platform/backend/internal/analytics"
	"commerce-platform/backend/internal/auth"
	basalamintegration "commerce-platform/backend/internal/basalam"
	"commerce-platform/backend/internal/catalog"
	"commerce-platform/backend/internal/commerce"
	"commerce-platform/backend/internal/importer"
	"commerce-platform/backend/internal/integrations"
	"commerce-platform/backend/internal/operations"
	"commerce-platform/backend/internal/promotions"
	"commerce-platform/backend/internal/reviews"
	"commerce-platform/backend/internal/storage"
	torobintegration "commerce-platform/backend/internal/torob"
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
	torob        *torobintegration.Service
	basalam      *basalamintegration.Service
	development  bool
	revealOTP    bool
	mockPayment  bool
}

func New(db *pgxpool.Pool, redisClient *redis.Client, repo *catalog.Repository, otp *auth.OTPService, tokens *auth.TokenService, commerceService *commerce.Service, media *storage.Local, imports *importer.Service, integrationService *integrations.Service, torobService *torobintegration.Service, basalamService *basalamintegration.Service, development, revealOTP, mockPayment bool) *Server {
	return &Server{repo: repo, db: db, redis: redisClient, otp: otp, tokens: tokens, commerce: commerceService, permissions: auth.NewPermissionService(db), access: auth.NewAccessService(db), catalogAdmin: catalog.NewAdminService(db), media: media, imports: imports, integrations: integrationService, operations: &operations.Service{DB: db}, analytics: &analytics.Service{DB: db}, promotions: promotions.New(db), afterSales: aftersales.New(db), reviews: reviews.New(db), torob: torobService, basalam: basalamService, development: development, revealOTP: revealOTP, mockPayment: mockPayment}
}
func (s *Server) Router(origin string) http.Handler {
	return cors(origin, s.RouteTree())
}

// RouteTree exposes the same route registry to offline contract tooling.
func (s *Server) RouteTree() chi.Router {
	r := chi.NewRouter()
	r.Use(middleware.RequestID, middleware.RealIP, middleware.Recoverer, restoreReadOnly, requestTimeout, securityHeaders)
	r.Get("/healthz", s.health)
	r.Get("/readyz", s.ready)
	r.Get("/media/*", s.serveMedia)
	r.Head("/media/*", s.serveMedia)
	r.Post("/torob_api/v3/products", s.torobProducts)
	r.Get("/torob/v1/orders", s.torobOrders)
	r.Route("/api/v1", func(r chi.Router) {
		s.storefrontPublicRoutes(r)
		r.Get("/integrations/basalam/callback", s.basalamOAuthCallback)
		r.Post("/integrations/basalam/webhook", s.basalamWebhook)
		r.Get("/storefront-palette", s.storefrontPalette)
		r.Get("/store-profile", s.getStoreProfile)
		r.Get("/collections", s.collections)
		r.Get("/hero-slides", s.heroSlides)
		r.Get("/content-pages/{slug}", s.contentPage)
		r.Get("/redirects/resolve", s.resolveRedirect)
		r.Get("/products", s.products)
		r.Get("/catalog/suggestions", s.catalogSuggestions)
		r.Get("/catalog/sitemap", s.catalogSitemap)
		r.Get("/products/{slug}", s.product)
		r.Get("/products/{slug}/reviews", s.productReviews)
		r.Get("/products/{slug}/related", s.relatedProducts)
		r.Get("/categories", s.categories)
		r.Get("/categories/{slug}/facets", s.categoryFacets)
		r.Get("/categories/{slug}/brands", s.categoryBrands)
		r.Get("/shipping-methods", s.shippingMethods)
		r.Get("/product-bundles", s.productBundles)
		r.Get("/order-payment-links/{id}/{token}", s.publicManualOrder)
		r.Post("/order-payment-links/{id}/{token}", s.publicManualOrder)
		r.Get("/guest/cart", s.guestCart)
		r.Post("/guest/cart/items", s.guestCart)
		r.Patch("/guest/cart/items/{variantID}", s.guestCart)
		r.Delete("/guest/cart/items/{variantID}", s.guestCart)
		r.Post("/auth/password", s.passwordLogin)
		r.Post("/auth/otp/request", s.requestOTP)
		r.Post("/auth/otp/verify", s.verifyOTP)
		r.Post("/auth/refresh", s.refresh)
		r.Post("/auth/logout", s.logout)
		r.Group(func(r chi.Router) {
			r.Use(s.authenticate)
			r.Get("/wallet", s.wallet)
			r.Get("/orders/{id}/reorder", s.reorder)
			r.Post("/orders/{id}/reorder", s.reorder)
			r.Put("/addresses/{id}", s.createAddress)
			r.Get("/me", s.me)
			r.Patch("/me", s.updateMe)
			r.Get("/addresses", s.addresses)
			r.Post("/addresses", s.createAddress)
			r.Delete("/addresses/{id}", s.deleteAddress)
			r.Get("/cart", s.getCart)
			r.Post("/cart/items", s.addCartItem)
			r.Patch("/cart/items/{variantID}", s.setCartItem)
			r.Delete("/cart/items/{variantID}", s.deleteCartItem)
			r.Get("/stock-watches", s.stockWatches)
			r.Put("/stock-watches/{id}", s.stockWatches)
			r.Delete("/stock-watches/{id}", s.stockWatches)
			r.Get("/wishlist", s.wishlist)
			r.Put("/wishlist/{productID}", s.addWishlist)
			r.Delete("/wishlist/{productID}", s.deleteWishlist)
			r.Post("/orders", s.createOrder)
			r.Post("/promotions/quote", s.promotionQuote)
			r.Get("/orders", s.orders)
			r.Get("/orders/{id}", s.order)
			r.Get("/orders/{id}/fulfillments", s.customerFulfillments)
			r.Get("/purchases/{itemID}/downloads/{fileID}", s.customerDownload)
			r.Head("/purchases/{itemID}/downloads/{fileID}", s.customerDownload)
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
			s.storefrontAdminRoutes(r)
			s.seoRoutes(r)
			r.With(s.requireAnyPermission("analytics.read")).Get("/catalog/activity", s.catalogActivity)
			r.With(s.requireAnyPermission("catalog.read")).Get("/catalog/issues", s.catalogIssues)
			r.With(s.requireAnyPermission("catalog.read")).Get("/catalog/aliases", s.searchAliases)
			r.With(s.requireAnyPermission("catalog.write")).Put("/catalog/aliases", s.searchAliases)
			r.With(s.requireAnyPermission("catalog.write")).Delete("/catalog/aliases", s.searchAliases)
			r.Get("/permissions", s.myAdminPermissions)
			r.With(s.requireAnyPermission("analytics.read")).Get("/operations/outbox", s.adminOutbox)
			r.With(s.requireAnyPermission("settings.write")).Post("/operations/outbox/{id}/retry", s.retryOutbox)
			r.With(s.requireAnyPermission("settings.write"), s.requireAnyPermission("refunds.write")).Post("/operations/payments/{id}/reconcile", s.reconcilePayment)
			r.With(s.requireAnyPermission("settings.write"), s.requireAnyPermission("refunds.write")).Get("/operations/payment-reconciliations", s.paymentReconciliations)
			r.Get("/views/{section}", s.adminSavedViews)
			r.Post("/views/{section}", s.adminSavedViews)
			r.Delete("/views/{section}/{id}", s.adminSavedViews)
			r.With(s.requireAnyPermission("orders.read", "returns.read", "catalog.read")).Get("/queue-counts", s.adminQueueCounts)
			r.With(s.requireAnyPermission(
				"analytics.read", "customers.read", "orders.read", "catalog.read", "promotions.read",
				"returns.read", "reviews.read", "content.read", "imports.read", "users.read",
				"roles.read", "settings.read", "settings.write",
			)).Get("/history", s.adminEntityHistory)
			r.With(s.requireAnyPermission("users.read")).Get("/history/staff-daily", s.adminStaffDailyHistory)
			r.With(s.requireAnyPermission("settings.read")).Get("/settings/external-keys/{provider}", s.externalCatalogKey)
			r.With(s.requireAnyPermission("settings.write")).Put("/settings/external-keys/{provider}", s.externalCatalogKey)
			r.With(s.requireAnyPermission("catalog.write")).Post("/catalog/bulk", s.bulkCatalog)
			r.With(s.requireAnyPermission("catalog.write")).Get("/catalog/bulk/preview", s.previewBulkCatalog)
			r.With(s.requireAnyPermission("catalog.read", "catalog.write")).Get("/inventory/{id}/codes", s.stockCodeList)
			r.With(s.requireAnyPermission("catalog.write")).Post("/inventory/{id}/receipts", s.receiveStock)
			r.With(s.requireAnyPermission("orders.read")).Get("/stock-trace", s.traceSearch)
			r.With(s.requireAnyPermission("orders.read", "orders.write")).Get("/orders/{id}/stock-trace", s.orderTrace)
			r.With(s.requireAnyPermission("orders.write")).Post("/orders/{id}/replace-expired", s.replaceExpired)
			r.With(s.requireAnyPermission("catalog.read", "catalog.write")).Get("/inventory/{id}/bulk", s.bulkStock)
			r.With(s.requireAnyPermission("catalog.write")).Put("/inventory/{id}/bulk", s.bulkStock)
			r.With(s.requireAnyPermission("wallet.write")).Put("/wallet/settings", s.walletSettings)
			r.With(s.requireAnyPermission("wallet.write")).Post("/customers/{id}/wallet", s.walletCredit)
			r.With(s.requireAnyPermission("customers.read")).Get("/customers/{id}/wallet", s.wallet)
			r.With(s.requireAnyPermission("customers.read")).Get("/customers/{id}/summary", s.customerSummary)
			r.With(s.requireAnyPermission("customers.read")).Get("/customers/{id}/history", s.customerHistory)
			r.With(s.requireAnyPermission("settings.read")).Get("/settings/last-change/{section}", s.adminSettingsLastChange)
			r.With(s.requireAnyPermission("settings.write")).Put("/store-profile", s.updateStoreProfile)
			r.With(s.requireAnyPermission("settings.write")).Post("/store-profile/media", s.uploadMedia)
			r.With(s.requireAnyPermission("settings.read")).Get("/shipping-methods", s.listManagedShipping)
			r.With(s.requireAnyPermission("settings.write")).Post("/shipping-methods", s.saveManagedShipping)
			r.With(s.requireAnyPermission("settings.write")).Put("/shipping-methods", s.saveManagedShipping)
			r.With(s.requireAnyPermission("catalog.read")).Get("/products", s.adminProducts)
			r.With(s.requireAnyPermission("catalog.write")).Post("/products", s.adminCreateProduct)
			r.With(s.requireAnyPermission("catalog.read")).Get("/products/{id}", s.adminProduct)
			r.With(s.requireAnyPermission("catalog.read")).Get("/products/{id}/related", s.adminRelatedProducts)
			r.With(s.requireAnyPermission("catalog.write")).Patch("/products/{id}", s.adminUpdateProductDetails)
			r.With(s.requireAnyPermission("catalog.write")).Put("/products/{id}/service-info", s.saveProductServiceInfo)
			r.With(s.requireAnyPermission("catalog.write")).Put("/products/{id}/seo", s.adminUpdateProductSEO)
			r.With(s.requireAnyPermission("catalog.write")).Put("/products/{id}/related", s.adminSetRelatedProducts)
			r.With(s.requireAnyPermission("catalog.write")).Post("/products/{id}/variants", s.adminCreateVariant)
			r.With(s.requireAnyPermission("catalog.write")).Post("/products/{id}/variants/matrix", s.adminVariantMatrix)
			r.With(s.requireAnyPermission("catalog.write")).Post("/products/{id}/stop-sales", s.adminStopProductSales)
			r.With(s.requireAnyPermission("catalog.write")).Put("/products/{id}/attributes", s.adminSetProductAttributes)
			r.With(s.requireAnyPermission("catalog.write")).Patch("/variants/{id}", s.adminUpdateVariant)
			r.With(s.requireAnyPermission("catalog.write")).Patch("/variants/{id}/quick", s.adminQuickUpdateVariant)
			r.With(s.requireAnyPermission("catalog.write")).Post("/products/{id}/media", s.adminAddProductMedia)
			r.With(s.requireAnyPermission("catalog.write")).Put("/products/{id}/media", s.adminSaveProductMedia)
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
			r.With(s.requireAnyPermission("catalog.read")).Get("/categories/{id}/attributes", s.categoryAttributeSettings)
			r.With(s.requireAnyPermission("catalog.read")).Get("/category-presets", s.listCategoryPresets)
			r.With(s.requireAnyPermission("catalog.write")).Post("/categories/{id}/presets", s.addCategoryPreset)
			r.With(s.requireAnyPermission("catalog.write")).Put("/categories/{id}/attributes", s.adminSetCategoryAttributes)
			r.With(s.requireAnyPermission("catalog.read")).Get("/attributes", s.adminAttributes)
			r.With(s.requireAnyPermission("catalog.write")).Post("/attributes", s.adminCreateAttribute)
			r.With(s.requireAnyPermission("catalog.write")).Post("/attributes/{id}/options", s.adminCreateAttributeOption)
			r.With(s.requireAnyPermission("catalog.write")).Post("/media", s.uploadMedia)
			r.With(s.requireAnyPermission("catalog.read", "catalog.write")).Get("/products/{id}/specialization", s.adminSpecializedProduct)
			r.With(s.requireAnyPermission("catalog.write")).Put("/products/{id}/specialization", s.adminSpecializedProduct)
			r.With(s.requireAnyPermission("catalog.write")).Post("/products/{id}/downloads", s.adminUploadDownload)
			r.With(s.requireAnyPermission("catalog.write")).Delete("/products/{id}/downloads/{fileID}", s.adminDisableDownload)
			r.With(s.requireAnyPermission("orders.read", "orders.write")).Get("/orders/{id}/fulfillments", s.adminFulfillments)
			r.With(s.requireAnyPermission("orders.write")).Put("/order-items/{itemID}/fulfillment", s.adminUpdateFulfillment)

			r.With(s.requireAnyPermission("imports.read")).Get("/imports", s.adminImports)
			r.With(s.requireAnyPermission("imports.write")).Post("/imports", s.adminCreateImport)
			r.With(s.requireAnyPermission("imports.write")).Post("/imports/sheet-snapshot", s.sheetSnapshot)
			r.With(s.requireAnyPermission("imports.write")).Get("/imports/sheet-fields", s.sheetFields)
			r.With(s.requireAnyPermission("imports.write")).Post("/imports/media", s.uploadMedia)
			r.With(s.requireAnyPermission("orders.read")).Get("/orders", s.adminOrders)
			r.With(s.requireAnyPermission("orders.write")).Post("/orders", s.adminCreateManualOrder)
			r.With(s.requireAnyPermission("orders.write")).Get("/order-products", s.adminOrderProducts)
			r.With(s.requireAnyPermission("orders.write")).Get("/orders/{id}/payment-link", s.adminManualOrderLink)
			r.With(s.requireAnyPermission("orders.read")).Get("/orders/{id}", s.adminOrder)
			r.With(s.requireAnyPermission("orders.write")).Patch("/orders/{id}", s.adminSetOrderStatus)
			r.With(s.requireAnyPermission("orders.write")).Put("/orders/{id}/shipment", s.adminSetShipment)
			r.With(s.requireAnyPermission("catalog.read")).Get("/inventory", s.adminInventory)
			r.With(s.requireAnyPermission("catalog.read")).Get("/inventory/{variantID}/movements", s.adminInventoryMovements)
			r.With(s.requireAnyPermission("catalog.write")).Post("/inventory/{variantID}/adjustments", s.adminAdjustInventory)
			r.With(s.requireAnyPermission("customers.read")).Get("/customers", s.adminCustomers)
			r.With(s.requireAnyPermission("users.read")).Get("/access/users", s.adminAccessUsers)
			r.With(s.requireAnyPermission("users.write"), s.requireAccessAdministrator).Post("/access/users", s.adminSaveStaff)
			r.With(s.requireAnyPermission("users.write"), s.requireAccessAdministrator).Patch("/access/users/{id}", s.adminSaveStaff)
			r.With(s.requireAnyPermission("users.write"), s.requireAccessAdministrator).Put("/access/users/{id}", s.adminSetUserAccess)
			r.With(s.requireAnyPermission("roles.read")).Get("/access/roles", s.adminAccessRoles)
			r.With(s.requireAnyPermission("roles.write"), s.requireAccessAdministrator).Post("/access/roles", s.adminCreateRole)
			r.With(s.requireAnyPermission("roles.write"), s.requireAccessAdministrator).Put("/access/roles/{id}", s.adminUpdateRole)
			r.With(s.requireAnyPermission("roles.write"), s.requireAccessAdministrator).Delete("/access/roles/{id}", s.adminDeleteRole)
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
			r.With(s.requireAnyPermission("content.write")).Delete("/content/pages/{id}", s.adminDeleteContentPage)
			r.With(s.requireAnyPermission("content.read")).Get("/content/collections", s.adminCollections)
			r.With(s.requireAnyPermission("content.read")).Get("/content/hero-slides", s.adminHeroSlides)
			r.With(s.requireAnyPermission("content.write")).Post("/content/hero-slides", s.adminSaveHeroSlide)
			r.With(s.requireAnyPermission("content.write")).Put("/content/hero-slides/{id}", s.adminSaveHeroSlide)
			r.With(s.requireAnyPermission("content.write")).Delete("/content/hero-slides/{id}", s.adminDeleteHeroSlide)
			r.With(s.requireAnyPermission("content.write")).Post("/content/media", s.uploadMedia)
			r.With(s.requireAnyPermission("content.read", "catalog.write", "settings.write")).Get("/content/media-library", s.adminEditorialMedia)
			r.With(s.requireAnyPermission("content.read", "catalog.write", "settings.write")).Get("/content/media-usage", s.adminMediaUsage)
			r.With(s.requireAnyPermission("content.read")).Get("/content/versions/{kind}/{id}", s.adminEditorialVersions)
			r.With(s.requireAnyPermission("content.write")).Get("/content/drafts/{kind}/{key}", s.adminEditorialDraft)
			r.With(s.requireAnyPermission("content.write")).Put("/content/drafts/{kind}/{key}", s.adminEditorialDraft)
			r.With(s.requireAnyPermission("content.write")).Post("/content/collections", s.adminCreateCollection)
			r.With(s.requireAnyPermission("content.write")).Put("/content/collections/{id}", s.adminUpdateCollection)
			r.With(s.requireAnyPermission("content.write")).Delete("/content/collections/{id}", s.adminDeleteCollection)
			r.With(s.requireAnyPermission("content.read")).Get("/content/redirects", s.adminRedirects)
			r.With(s.requireAnyPermission("content.write")).Put("/content/redirects", s.adminUpsertRedirect)
			r.With(s.requireAnyPermission("content.write")).Delete("/content/redirects", s.adminDeleteRedirect)
			r.With(s.requireAnyPermission("settings.read")).Get("/settings/integrations", s.adminIntegrationSettings)
			r.With(s.requireAnyPermission("settings.write")).Put("/settings/integrations/{kind}", s.adminSaveIntegrationSettings)
			r.With(s.requireAnyPermission("settings.read")).Get("/integrations/torob/shop", s.adminTorobShop)
			r.With(s.requireAnyPermission("settings.read")).Post("/integrations/torob/products", s.adminTorobProducts)
			r.With(s.requireAnyPermission("settings.write")).Post("/integrations/torob/products/active", s.adminTorobProductsActive)
			r.With(s.requireAnyPermission("settings.read")).Get("/integrations/basalam/status", s.adminBasalamStatus)
			r.With(s.requireAnyPermission("settings.write")).Post("/integrations/basalam/oauth/start", s.adminBasalamOAuthStart)
			r.With(s.requireAnyPermission("settings.write")).Post("/integrations/basalam/webhook/register", s.adminBasalamRegisterWebhook)
			r.With(s.requireAnyPermission("settings.write")).Post("/integrations/basalam/sync", s.adminBasalamQueueSync)
			r.With(s.requireAnyPermission("settings.read")).Get("/integrations/basalam/sync-jobs", s.adminBasalamSyncJobs)
			r.With(s.requireAnyPermission("settings.read")).Get("/integrations/basalam/categories", s.adminBasalamCategories)
			r.With(s.requireAnyPermission("settings.read")).Get("/integrations/basalam/remote-categories", s.adminBasalamRemoteCategories)
			r.With(s.requireAnyPermission("settings.write")).Put("/integrations/basalam/categories", s.adminBasalamCategories)
			r.With(s.requireAnyPermission("settings.read")).Get("/integrations/basalam/attributes", s.adminBasalamAttributeMappings)
			r.With(s.requireAnyPermission("settings.write")).Put("/integrations/basalam/attributes", s.adminBasalamAttributeMappings)
			r.With(s.requireAnyPermission("orders.read")).Get("/integrations/basalam/parcels", s.adminBasalamParcels)
			r.With(s.requireAnyPermission("orders.write")).Post("/integrations/basalam/parcels/refresh", s.adminBasalamRefreshParcels)
			r.With(s.requireAnyPermission("orders.write")).Post("/integrations/basalam/parcels/{id}/{action}", s.adminBasalamParcelAction)
		})
	})
	return r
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
func (s *Server) catalogSitemap(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(r.Context(), `SELECT p.slug,coalesce(s.canonical_url,'') AS canonical FROM products p
 LEFT JOIN seo_metadata s ON s.product_id=p.id WHERE p.state='active' AND p.slug>$1
 AND coalesce(s.robots,'') !~* '(^|[,[:space:]])(noindex|none)($|[,[:space:]])'
 ORDER BY p.slug LIMIT 500`, r.URL.Query().Get("after"))
	if err == nil {
		entries, e := pgx.CollectRows(rows, pgx.RowToMap)
		if e == nil {
			write(w, 200, map[string]any{"data": entries})
			return
		}
	}
	problem(w, 500, "sitemap_failed", "دریافت نشانی محصولات انجام نشد.")
}
func (s *Server) catalogSuggestions(w http.ResponseWriter, r *http.Request) {
	term := strings.TrimSpace(r.URL.Query().Get("q"))
	if len([]rune(term)) < 2 || len([]rune(term)) > 120 {
		write(w, 200, map[string]any{"data": []catalog.Suggestion{}})
		return
	}
	items, err := s.repo.Suggestions(r.Context(), term)
	if err != nil {
		problem(w, 500, "search_failed", "دریافت پیشنهادها انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": items})
}
func priceBound(value string) (*int64, error) {
	if value == "" {
		return nil, nil
	}
	amount, err := strconv.ParseInt(value, 10, 64)
	if err != nil || amount < 0 {
		return nil, errors.New("invalid price bound")
	}
	return &amount, nil
}

func (s *Server) products(w http.ResponseWriter, r *http.Request) {
	limit := intParam(r, "limit", 12, 1, 50)
	offset := intParam(r, "offset", 0, 0, 10000)
	filter := catalog.Filter{Query: r.URL.Query().Get("q"), Category: r.URL.Query().Get("category"), Brand: r.URL.Query().Get("brand"), Sort: r.URL.Query().Get("sort"), Available: r.URL.Query().Get("available") == "true", Limit: limit, Offset: offset}
	filter.Compact = r.URL.Query().Get("view") == "card"
	if len([]rune(filter.Query)) > 200 {
		problem(w, 400, "invalid_query", "عبارت جست‌وجو بیش از حد طولانی است.")
		return
	}
	filter.Attributes = catalogAttributeFilter(r)
	if len(filter.Attributes) > 16 {
		problem(w, 400, "too_many_attributes", "حداکثر ۱۶ ویژگی را انتخاب کنید.")
		return
	}
	var minErr, maxErr error
	filter.MinPrice, minErr = priceBound(r.URL.Query().Get("min_price"))
	filter.MaxPrice, maxErr = priceBound(r.URL.Query().Get("max_price"))
	if minErr != nil || maxErr != nil || (filter.MinPrice != nil && filter.MaxPrice != nil && *filter.MinPrice > *filter.MaxPrice) {
		problem(w, 400, "invalid_price_range", "بازهٔ قیمت به ریال معتبر نیست.")
		return
	}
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
	if offset == 0 && strings.TrimSpace(filter.Query) != "" {
		emptyResults := 0
		if total == 0 {
			emptyResults = 1
		}
		_, _ = s.db.Exec(r.Context(), `INSERT INTO catalog_search_daily(day,term,requests,empty_results)
  VALUES((now() AT TIME ZONE 'Asia/Tehran')::date,lower(trim($1::text)),1,$2)
  ON CONFLICT(day,term) DO UPDATE SET requests=catalog_search_daily.requests+1,empty_results=catalog_search_daily.empty_results+excluded.empty_results`, filter.Query, emptyResults)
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
			if cookie, err := r.Cookie(sessionCookie(r, "access")); err == nil {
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
	s.startSession(w, r, userID, role)
}

func (s *Server) startSession(w http.ResponseWriter, r *http.Request, userID, role string) {
	access, refresh, err := s.tokens.Pair(userID, role)
	if err != nil {
		problem(w, 500, "internal_error", "ورود انجام نشد.")
		return
	}
	if _, err = s.db.Exec(r.Context(), `INSERT INTO user_sessions(user_id,refresh_token_hash,expires_at,user_agent) VALUES($1,$2,now()+interval '30 days',$3)`, userID, auth.HashToken(refresh), r.UserAgent()); err != nil {
		problem(w, 500, "internal_error", "ورود انجام نشد.")
		return
	}
	guestMerged := false
	if hash := guestHash(r); hash != "" && r.Header.Get("X-Commerce-Client") != "admin" {
		if err = s.commerce.MergeGuestCart(r.Context(), hash, userID); err != nil {
			problem(w, 500, "cart_merge_failed", "ادغام سبد خرید انجام نشد.")
			return
		}
		guestMerged = true
		s.guestCookie(w, "", -1)
	}
	s.setSessionCookies(w, r, access, refresh)
	write(w, 200, map[string]any{"access_token": access, "token_type": "Bearer", "expires_in": 900, "guest_cart_merged": guestMerged})
}
func (s *Server) refresh(w http.ResponseWriter, r *http.Request) {
	cookie, err := r.Cookie(sessionCookie(r, "refresh"))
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
	s.setSessionCookies(w, r, access, refresh)
	write(w, 200, map[string]any{"access_token": access, "token_type": "Bearer", "expires_in": 900})
}
func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	if cookie, err := r.Cookie(sessionCookie(r, "refresh")); err == nil {
		_, _ = s.db.Exec(r.Context(), `UPDATE user_sessions SET revoked_at=now() WHERE refresh_token_hash=$1 AND revoked_at IS NULL`, auth.HashToken(cookie.Value))
	}
	http.SetCookie(w, &http.Cookie{Name: sessionCookie(r, "refresh"), Value: "", Path: "/api/v1/auth", HttpOnly: true, Secure: !s.development, SameSite: http.SameSiteStrictMode, MaxAge: -1})
	http.SetCookie(w, &http.Cookie{Name: sessionCookie(r, "access"), Value: "", Path: "/", HttpOnly: true, Secure: !s.development, SameSite: http.SameSiteStrictMode, MaxAge: -1})
	w.WriteHeader(http.StatusNoContent)
}

// Keep the existing cookie names for legacy storefronts and the admin application.
func sessionCookie(r *http.Request, kind string) string {
	if r.Header.Get("X-Commerce-Client") == "storefront" {
		return "commerce_customer_" + kind
	}
	return "commerce_" + kind
}
func (s *Server) setSessionCookies(w http.ResponseWriter, r *http.Request, access, refresh string) {
	http.SetCookie(w, &http.Cookie{Name: sessionCookie(r, "refresh"), Value: refresh, Path: "/api/v1/auth", HttpOnly: true, Secure: !s.development, SameSite: http.SameSiteStrictMode, MaxAge: 2592000})
	http.SetCookie(w, &http.Cookie{Name: sessionCookie(r, "access"), Value: access, Path: "/", HttpOnly: true, Secure: !s.development, SameSite: http.SameSiteStrictMode, MaxAge: 900})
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
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, Idempotency-Key, X-Commerce-Client")
			w.Header().Set("Access-Control-Allow-Methods", "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Max-Age", "600")
			w.WriteHeader(204)
			return
		}
		next.ServeHTTP(w, r)
	})
}
