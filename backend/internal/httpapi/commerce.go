package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"commerce-platform/backend/internal/auth"
	"commerce-platform/backend/internal/commerce"
	"commerce-platform/backend/internal/payment"
	"commerce-platform/backend/internal/promotions"
	torobintegration "commerce-platform/backend/internal/torob"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

var postalCodePattern = regexp.MustCompile(`^[0-9]{10}$`)

func (s *Server) currentUser(r *http.Request) (auth.Claims, bool) {
	claims, ok := r.Context().Value(authContextKey{}).(auth.Claims)
	return claims, ok
}
func (s *Server) product(w http.ResponseWriter, r *http.Request) {
	item, err := s.repo.BySlug(r.Context(), chi.URLParam(r, "slug"))
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, 404, "not_found", "محصول پیدا نشد.")
		return
	}
	if err != nil {
		problem(w, 500, "internal_error", "دریافت محصول انجام نشد.")
		return
	}
	if !restoreReadOnlyEnabled() {
		_ = s.repo.RecordView(r.Context(), item.ID)
	}
	write(w, 200, map[string]any{"data": item})
}
func (s *Server) categories(w http.ResponseWriter, r *http.Request) {
	items, err := s.repo.Categories(r.Context())
	if err != nil {
		problem(w, 500, "internal_error", "دریافت دسته‌ها انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": items})
}
func (s *Server) categoryBrands(w http.ResponseWriter, r *http.Request) {
	items, err := s.repo.CategoryBrands(r.Context(), chi.URLParam(r, "slug"))
	if err != nil {
		problem(w, 500, "internal_error", "دریافت برندهای دسته انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": items})
}
func (s *Server) shippingMethods(w http.ResponseWriter, r *http.Request) {
	subtotal, err := strconv.ParseInt(r.URL.Query().Get("subtotal"), 10, 64)
	if err != nil || subtotal < 0 {
		subtotal = 0
	}
	items, err := s.commerce.ShippingMethods(r.Context(), subtotal, r.URL.Query().Get("province"))
	if err != nil {
		problem(w, 500, "internal_error", "دریافت روش‌های ارسال انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": items})
}

func (s *Server) me(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	profile, err := s.commerce.Profile(r.Context(), claims.UserID)
	if err != nil {
		problem(w, 404, "not_found", "حساب کاربری پیدا نشد.")
		return
	}
	write(w, 200, map[string]any{"data": profile})
}
func (s *Server) updateMe(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	var body struct {
		FirstName string `json:"first_name"`
		LastName  string `json:"last_name"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	body.FirstName = strings.TrimSpace(body.FirstName)
	body.LastName = strings.TrimSpace(body.LastName)
	if len([]rune(body.FirstName)) > 80 || len([]rune(body.LastName)) > 80 {
		problem(w, 422, "invalid_name", "نام واردشده معتبر نیست.")
		return
	}
	profile, err := s.commerce.UpdateProfile(r.Context(), claims.UserID, body.FirstName, body.LastName)
	if err != nil {
		problem(w, 500, "internal_error", "ذخیرهٔ اطلاعات انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": profile})
}
func (s *Server) addresses(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	items, err := s.commerce.Addresses(r.Context(), claims.UserID)
	if err != nil {
		problem(w, 500, "internal_error", "دریافت نشانی‌ها انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": items})
}
func (s *Server) createAddress(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	var body commerce.Address
	if decodeJSON(w, r, &body) != nil {
		return
	}
	phone, err := auth.NormalizeIranianMobile(body.Phone)
	if err != nil {
		problem(w, 422, "invalid_phone", "شماره موبایل معتبر نیست.")
		return
	}
	body.Phone = phone
	body.PostalCode = normalizeDigits(body.PostalCode)
	if !postalCodePattern.MatchString(body.PostalCode) || strings.TrimSpace(body.Province) == "" || strings.TrimSpace(body.City) == "" || len([]rune(strings.TrimSpace(body.Address))) < 5 {
		problem(w, 422, "invalid_address", "نشانی یا کد پستی معتبر نیست.")
		return
	}
	var item commerce.Address
	if id := chi.URLParam(r, "id"); id != "" {
		err = s.db.QueryRow(r.Context(), `UPDATE addresses SET title=$3,recipient_name=$4,phone=$5,province=$6,city=$7,street_address=$8,postal_code=$9 WHERE id=$1 AND user_id=$2 RETURNING id::text`, id, claims.UserID, body.Title, body.RecipientName, body.Phone, body.Province, body.City, body.Address, body.PostalCode).Scan(&body.ID)
		if errors.Is(err, pgx.ErrNoRows) {
			problem(w, 404, "not_found", "نشانی پیدا نشد.")
			return
		}
		item = body
	} else {
		item, err = s.commerce.CreateAddress(r.Context(), claims.UserID, body)
	}
	if err != nil {
		problem(w, 500, "internal_error", "ذخیرهٔ نشانی انجام نشد.")
		return
	}
	status := http.StatusCreated
	if r.Method == "PUT" {
		status = http.StatusOK
	}
	write(w, status, map[string]any{"data": item})
}
func (s *Server) deleteAddress(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	err := s.commerce.DeleteAddress(r.Context(), claims.UserID, chi.URLParam(r, "id"))
	if errors.Is(err, commerce.ErrNotFound) {
		problem(w, 404, "not_found", "نشانی پیدا نشد.")
		return
	}
	if err != nil {
		problem(w, 500, "internal_error", "حذف نشانی انجام نشد.")
		return
	}
	w.WriteHeader(204)
}

func (s *Server) getCart(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	cart, err := s.commerce.Cart(r.Context(), claims.UserID)
	if err != nil {
		problem(w, 500, "internal_error", "دریافت سبد انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": cart})
}
func (s *Server) addCartItem(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	var body struct {
		ProductID string `json:"product_id"`
		VariantID string `json:"variant_id"`
		Quantity  int    `json:"quantity"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	cart, err := s.commerce.AddCartItem(r.Context(), claims.UserID, body.ProductID, body.VariantID, body.Quantity)
	if handleCommerceError(w, err) {
		return
	}
	write(w, 200, map[string]any{"data": cart})
}
func (s *Server) setCartItem(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	var body struct {
		Quantity int `json:"quantity"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	cart, err := s.commerce.SetCartItem(r.Context(), claims.UserID, chi.URLParam(r, "variantID"), body.Quantity)
	if handleCommerceError(w, err) {
		return
	}
	write(w, 200, map[string]any{"data": cart})
}
func (s *Server) deleteCartItem(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	cart, err := s.commerce.SetCartItem(r.Context(), claims.UserID, chi.URLParam(r, "variantID"), 0)
	if handleCommerceError(w, err) {
		return
	}
	write(w, 200, map[string]any{"data": cart})
}

func (s *Server) wishlist(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	items, err := s.commerce.Wishlist(r.Context(), claims.UserID)
	if err != nil {
		problem(w, 500, "internal_error", "دریافت علاقه‌مندی‌ها انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": items})
}
func (s *Server) addWishlist(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	err := s.commerce.SetWishlist(r.Context(), claims.UserID, chi.URLParam(r, "productID"), true)
	if handleCommerceError(w, err) {
		return
	}
	w.WriteHeader(204)
}
func (s *Server) deleteWishlist(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	err := s.commerce.SetWishlist(r.Context(), claims.UserID, chi.URLParam(r, "productID"), false)
	if err != nil {
		problem(w, 500, "internal_error", "حذف علاقه‌مندی انجام نشد.")
		return
	}
	w.WriteHeader(204)
}

func (s *Server) requireVerifiedMobile(w http.ResponseWriter, r *http.Request, userID string) bool {
	var verified bool
	err := s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM users WHERE id=$1 AND is_active AND phone IS NOT NULL AND phone_verified_at IS NOT NULL)`, userID).Scan(&verified)
	if err != nil {
		problem(w, 500, "verification_check_failed", "بررسی تأیید شماره موبایل انجام نشد.")
		return false
	}
	if !verified {
		problem(w, 403, "mobile_verification_required", "برای پرداخت، ابتدا با شماره موبایل و کد تأیید وارد شوید.")
	}
	return verified
}

func (s *Server) createOrder(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	if !s.requireVerifiedMobile(w, r, claims.UserID) {
		return
	}
	var body struct {
		WalletRial     int64  `json:"wallet_rial"`
		AddressID      string `json:"address_id"`
		ShippingMethod string `json:"shipping_method"`
		PromotionCode  string `json:"promotion_code"`
		Note           string `json:"note"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	torobClickID := ""
	if clickCookie, cookieErr := r.Cookie("torob_clid"); cookieErr == nil {
		if capturedCookie, capturedErr := r.Cookie("torob_clid_at"); capturedErr == nil {
			capturedAt, parseErr := strconv.ParseInt(capturedCookie.Value, 10, 64)
			age := time.Since(time.Unix(capturedAt, 0))
			if parseErr == nil && age >= 0 && age <= 168*time.Hour {
				torobClickID, _ = torobintegration.ValidateClickID(clickCookie.Value)
			}
		}
	}
	order, err := s.commerce.CreateOrderWithAttribution(r.Context(), claims.UserID, body.AddressID, body.ShippingMethod, strings.TrimSpace(body.PromotionCode), strings.TrimSpace(body.Note), r.Header.Get("Idempotency-Key"), torobClickID, body.WalletRial)
	if handleCommerceError(w, err) {
		return
	}
	write(w, 201, map[string]any{"data": order})
}

func (s *Server) promotionQuote(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	var body struct {
		Code           string `json:"code"`
		ShippingMethod string `json:"shipping_method"`
		AddressID      string `json:"address_id"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	quote, err := s.commerce.PromotionQuote(r.Context(), claims.UserID, body.Code, body.ShippingMethod, body.AddressID)
	if handleCommerceError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": quote})
}
func (s *Server) orders(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	var limit *int
	if r.URL.Query().Has("limit") {
		n := intParam(r, "limit", 25, 1, 100)
		limit = &n
	}
	items, err := s.commerce.OrderPage(r.Context(), claims.UserID, r.URL.Query().Get("q"), limit, intParam(r, "offset", 0, 0, 100000000))
	if err != nil {
		problem(w, 500, "internal_error", "دریافت سفارش‌ها انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": items})
}
func (s *Server) order(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	item, err := s.commerce.Order(r.Context(), claims.UserID, chi.URLParam(r, "id"))
	if handleCommerceError(w, err) {
		return
	}
	write(w, 200, map[string]any{"data": item})
}
func (s *Server) retryOrderPayment(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	if !s.requireVerifiedMobile(w, r, claims.UserID) {
		return
	}
	item, err := s.commerce.RetryPayment(r.Context(), claims.UserID, chi.URLParam(r, "id"), r.Header.Get("Idempotency-Key"))
	if handleCommerceError(w, err) {
		return
	}
	write(w, 200, map[string]any{"data": item})
}
func (s *Server) paymentCallback(w http.ResponseWriter, r *http.Request) {
	authority := r.URL.Query().Get("trackId")
	if authority == "" {
		authority = r.URL.Query().Get("authority")
	}
	success := r.URL.Query().Get("success") == "1" || strings.EqualFold(r.URL.Query().Get("success"), "true")
	order, err := s.commerce.CompletePayment(r.Context(), authority, success)
	if wantsJSON(r) {
		if handleCommerceError(w, err) {
			return
		}
		write(w, 200, map[string]any{"data": order})
		return
	}
	if order.ID == "" && err != nil {
		handleCommerceError(w, err)
		return
	}
	status := "failed"
	if errors.Is(err, commerce.ErrVerificationPending) {
		status = "pending"
	}
	if err == nil && order.Status == "paid" {
		status = "success"
	}
	http.Redirect(w, r, s.paymentReturnURL(r, order.ID, status), http.StatusSeeOther)
}
func (s *Server) mockPaymentComplete(w http.ResponseWriter, r *http.Request) {
	if !s.mockPayment {
		problem(w, 404, "not_found", "مسیر پیدا نشد.")
		return
	}
	order, err := s.commerce.CompletePayment(r.Context(), chi.URLParam(r, "authority"), true)
	if wantsJSON(r) {
		if handleCommerceError(w, err) {
			return
		}
		write(w, 200, map[string]any{"data": order, "message": "پرداخت آزمایشی با موفقیت ثبت شد."})
		return
	}
	status := "failed"
	if err == nil && order.Status == "paid" {
		status = "success"
	}
	http.Redirect(w, r, s.paymentReturnURL(r, order.ID, status), http.StatusSeeOther)
}

func wantsJSON(r *http.Request) bool {
	return r.URL.Query().Get("format") == "json" || strings.Contains(r.Header.Get("Accept"), "application/json")
}

func paymentResultURL(origin, orderID, status string) string {
	query := url.Values{"order": {orderID}, "status": {status}}
	return strings.TrimRight(origin, "/") + "/payment-result?" + query.Encode()
}

func decodeJSON(w http.ResponseWriter, r *http.Request, destination any) error {
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(destination); err != nil {
		problem(w, 400, "invalid_request", "اطلاعات درخواست معتبر نیست.")
		return err
	}
	return nil
}
func handleCommerceError(w http.ResponseWriter, err error) bool {
	if err == nil {
		return false
	}
	switch {
	case errors.Is(err, commerce.ErrVerificationPending):
		problem(w, 409, "verification_pending", "نتیجهٔ پرداخت در حال بررسی است.")
	case errors.Is(err, payment.ErrUnavailable):
		problem(w, 503, "payment_unavailable", "درگاه پرداخت فروشگاه در دسترس نیست. لطفاً با پشتیبانی فروشگاه تماس بگیرید.")
	case errors.Is(err, payment.ErrStartFailed):
		problem(w, 502, "payment_start_failed", "دریافت لینک پرداخت از زیبال انجام نشد.")
	case errors.Is(err, commerce.ErrNotFound):
		problem(w, 404, "not_found", "مورد درخواستی پیدا نشد.")
	case errors.Is(err, commerce.ErrOutOfStock):
		problem(w, 409, "out_of_stock", "موجودی کالا کافی نیست.")
	case errors.Is(err, commerce.ErrEmptyCart):
		problem(w, 409, "empty_cart", "سبد خرید خالی است.")
	case errors.Is(err, commerce.ErrConflict):
		problem(w, 409, "conflict", "درخواست با وضعیت فعلی سازگار نیست.")
	case errors.Is(err, promotions.ErrNotFound):
		problem(w, 422, "promotion_not_found", "کد تخفیف معتبر یا فعال نیست.")
	case errors.Is(err, promotions.ErrMinimum):
		problem(w, 422, "promotion_minimum", "حداقل مبلغ لازم برای این کد تخفیف تأمین نشده است.")
	case errors.Is(err, promotions.ErrUsageExhausted):
		problem(w, 409, "promotion_usage_exhausted", "ظرفیت استفاده از این کد تخفیف تکمیل شده است.")
	case errors.Is(err, promotions.ErrInvalid):
		problem(w, 422, "promotion_invalid", "این کد تخفیف برای سبد فعلی قابل استفاده نیست.")
	default:
		problem(w, 500, "internal_error", "انجام عملیات ممکن نشد.")
	}
	return true
}
func normalizeDigits(value string) string {
	return strings.NewReplacer("۰", "0", "۱", "1", "۲", "2", "۳", "3", "۴", "4", "۵", "5", "۶", "6", "۷", "7", "۸", "8", "۹", "9", "٠", "0", "١", "1", "٢", "2", "٣", "3", "٤", "4", "٥", "5", "٦", "6", "٧", "7", "٨", "8", "٩", "9", " ", "", "-", "").Replace(value)
}
