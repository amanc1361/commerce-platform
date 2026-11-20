package httpapi

import (
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/dysonkala/platform/backend/internal/commerce"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type storeLink struct {
	Label string `json:"label"`
	Href  string `json:"href"`
}

type storeProfile struct {
	Name           string      `json:"name"`
	Logo           string      `json:"logo_url"`
	Favicon        string      `json:"favicon_url"`
	Phone          string      `json:"phone"`
	Email          string      `json:"email"`
	Address        string      `json:"address"`
	Social         string      `json:"social_url"`
	SEOTitle       string      `json:"seo_title"`
	SEODescription string      `json:"seo_description"`
	MenuLinks      []storeLink `json:"menu_links"`
	FooterLinks    []storeLink `json:"footer_links"`
}

func (s *Server) getStoreProfile(w http.ResponseWriter, r *http.Request) {
	var profile storeProfile
	err := s.db.QueryRow(r.Context(), "SELECT profile FROM store_profile WHERE singleton").Scan(&profile)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		problem(w, 500, "profile_unavailable", "خواندن شناسنامه فروشگاه انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": profile})
}

func publicProfileURL(value string) bool {
	if value == "" {
		return true
	}
	u, err := url.Parse(value)
	return err == nil && !strings.Contains(value, "\\") && u.User == nil &&
		((u.Scheme == "https" && u.Hostname() != "") ||
			(u.Scheme == "" && u.Host == "" && strings.HasPrefix(value, "/") && !strings.HasPrefix(value, "//")))
}

func (s *Server) updateStoreProfile(w http.ResponseWriter, r *http.Request) {
	var profile storeProfile
	if decodeJSON(w, r, &profile) != nil {
		return
	}
	for _, field := range []*string{&profile.Name, &profile.Logo, &profile.Favicon, &profile.Phone, &profile.Email, &profile.Address, &profile.Social, &profile.SEOTitle, &profile.SEODescription} {
		*field = strings.TrimSpace(*field)
		if utf8.RuneCountInString(*field) > 500 {
			problem(w, 422, "invalid_profile", "هر فیلد حداکثر ۵۰۰ نویسه است.")
			return
		}
	}
	if profile.Name == "" || !publicProfileURL(profile.Logo) || !publicProfileURL(profile.Favicon) || !publicProfileURL(profile.Social) {
		problem(w, 422, "invalid_profile", "نام فروشگاه و نشانی‌های HTTPS یا مسیرهای داخلی را بررسی کنید.")
		return
	}
	for _, links := range [][]storeLink{profile.MenuLinks, profile.FooterLinks} {
		if len(links) > 15 {
			problem(w, 422, "invalid_store_links", "برای هر بخش حداکثر ۱۵ پیوند ثبت کنید.")
			return
		}
		for index := range links {
			link := &links[index]
			link.Label = strings.TrimSpace(link.Label)
			link.Href = strings.TrimSpace(link.Href)
			if link.Label == "" || utf8.RuneCountInString(link.Label) > 80 || link.Href == "" ||
				utf8.RuneCountInString(link.Href) > 500 || !publicProfileURL(link.Href) {
				problem(w, 422, "invalid_store_links", "عنوان و نشانی داخلی یا HTTPS پیوندها را بررسی کنید.")
				return
			}
		}
	}
	_, err := s.db.Exec(r.Context(), `INSERT INTO store_profile(profile) VALUES ($1)
		ON CONFLICT(singleton) DO UPDATE SET profile=EXCLUDED.profile`, profile)
	if err != nil {
		problem(w, 500, "profile_save_failed", "ذخیره شناسنامه فروشگاه انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": profile})
}

type managedShippingMethod struct {
	Code         string   `json:"code"`
	Name         string   `json:"name"`
	Price        int64    `json:"base_price_rial"`
	Active       bool     `json:"is_active"`
	FreeFrom     *int64   `json:"free_from_subtotal_rial"`
	Provinces    []string `json:"provinces"`
	DeliveryNote string   `json:"delivery_note"`
}

var shippingMethodCode = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,39}$`)

func (s *Server) listManagedShipping(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(r.Context(), "SELECT code,name,base_price_rial,is_active,free_from_subtotal_rial,provinces,delivery_note FROM shipping_methods ORDER BY name,code")
	if err == nil {
		var methods []managedShippingMethod
		methods, err = pgx.CollectRows(rows, pgx.RowToStructByPos[managedShippingMethod])
		if err == nil {
			if methods == nil {
				methods = []managedShippingMethod{}
			}
			write(w, 200, map[string]any{"data": methods})
			return
		}
	}
	problem(w, 500, "shipping_unavailable", "خواندن روش‌های ارسال انجام نشد.")
}

func (s *Server) saveManagedShipping(w http.ResponseWriter, r *http.Request) {
	var method managedShippingMethod
	if decodeJSON(w, r, &method) != nil {
		return
	}
	method.Name = strings.TrimSpace(method.Name)
	provinces := make([]string, 0, len(method.Provinces))
	seen := make(map[string]bool)
	for _, raw := range method.Provinces {
		province := commerce.NormalizeShippingProvince(raw)
		if province == "" || utf8.RuneCountInString(province) > 80 || len(method.Provinces) > 31 {
			problem(w, 422, "invalid_shipping_provinces", "فهرست استان‌های ارسال معتبر نیست.")
			return
		}
		if !seen[province] {
			provinces = append(provinces, province)
			seen[province] = true
		}
	}
	method.Provinces = provinces
	if method.FreeFrom != nil && (*method.FreeFrom <= 0 || *method.FreeFrom > 9007199254740991) {
		problem(w, 422, "invalid_shipping_threshold", "حداقل خرید برای ارسال رایگان باید مبلغی مثبت به ریال باشد.")
		return
	}
	if utf8.RuneCountInString(method.DeliveryNote) > 150 || !shippingMethodCode.MatchString(method.Code) || method.Name == "" || utf8.RuneCountInString(method.Name) > 120 || method.Price < 0 || method.Price > 9007199254740991 {
		problem(w, 422, "invalid_shipping", "شناسه، نام و هزینه روش ارسال را بررسی کنید.")
		return
	}
	var err error
	if r.Method == http.MethodPost {
		_, err = s.db.Exec(r.Context(), `INSERT INTO shipping_methods(code,name,base_price_rial,is_active,free_from_subtotal_rial,provinces,delivery_note) VALUES ($1,$2,$3,$4,$5,$6,$7)`, method.Code, method.Name, method.Price, method.Active, method.FreeFrom, method.Provinces, method.DeliveryNote)
	} else {
		var tag pgconn.CommandTag
		tag, err = s.db.Exec(r.Context(), `UPDATE shipping_methods SET name=$2,base_price_rial=$3,is_active=$4,free_from_subtotal_rial=$5,provinces=$6,delivery_note=$7 WHERE code=$1`, method.Code, method.Name, method.Price, method.Active, method.FreeFrom, method.Provinces, method.DeliveryNote)
		if err == nil && tag.RowsAffected() == 0 {
			problem(w, 404, "shipping_not_found", "روش ارسال پیدا نشد.")
			return
		}
	}
	if err != nil {
		var dbError *pgconn.PgError
		if errors.As(err, &dbError) && dbError.Code == "23505" {
			problem(w, 409, "shipping_code_exists", "این شناسه قبلاً ثبت شده است.")
			return
		}
		problem(w, 500, "shipping_save_failed", "ذخیره روش ارسال انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": method})
}
