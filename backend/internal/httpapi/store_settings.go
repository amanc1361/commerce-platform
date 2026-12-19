package httpapi

import (
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"

	"commerce-platform/backend/internal/commerce"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type storeLink struct {
	Label string `json:"label"`
	Href  string `json:"href"`
}

type storeProfile struct {
	Revision              *int64      `json:"revision"`
	Name                  string      `json:"name"`
	Logo                  string      `json:"logo_url"`
	Favicon               string      `json:"favicon_url"`
	Phone                 string      `json:"phone"`
	Email                 string      `json:"email"`
	Address               string      `json:"address"`
	Social                string      `json:"social_url"`
	SEOTitle              string      `json:"seo_title"`
	SEODescription        string      `json:"seo_description"`
	MenuLinks             []storeLink `json:"menu_links"`
	GalleryImage          string      `json:"gallery_image_url"`
	GuideImage            string      `json:"guide_image_url"`
	EnamadID              string      `json:"enamad_id"`
	EnamadCode            string      `json:"enamad_code"`
	AnnouncementText      string      `json:"announcement_text"`
	AnnouncementLinkLabel string      `json:"announcement_link_label"`
	AnnouncementLinkHref  string      `json:"announcement_link_href"`
	FooterMobile          string      `json:"footer_mobile"`
	FooterLandline        string      `json:"footer_landline"`
	FooterAddress         string      `json:"footer_address"`
	FooterLinks           []storeLink `json:"footer_links"`
}

var (
	publicPhonePattern = regexp.MustCompile(`^\+[1-9][0-9]{7,14}$`)
	enamadIDPattern    = regexp.MustCompile(`^[0-9]{1,20}$`)
	enamadCodePattern  = regexp.MustCompile(`^[A-Za-z0-9_-]{1,128}$`)
)

func (s *Server) getStoreProfile(w http.ResponseWriter, r *http.Request) {
	var profile storeProfile
	var revision int64
	err := s.db.QueryRow(r.Context(), "SELECT profile,revision FROM store_profile WHERE singleton").Scan(&profile, &revision)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		problem(w, 500, "profile_unavailable", "خواندن شناسنامه فروشگاه انجام نشد.")
		return
	}
	profile.Revision = &revision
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
	if !requireEditRevision(w, profile.Revision) {
		return
	}
	for _, field := range []*string{&profile.Name, &profile.Logo, &profile.Favicon, &profile.Phone, &profile.Email, &profile.Address, &profile.Social, &profile.SEOTitle, &profile.SEODescription, &profile.GalleryImage, &profile.GuideImage, &profile.EnamadID, &profile.EnamadCode, &profile.AnnouncementText, &profile.AnnouncementLinkLabel, &profile.AnnouncementLinkHref, &profile.FooterMobile, &profile.FooterLandline, &profile.FooterAddress} {
		*field = strings.TrimSpace(*field)
		if utf8.RuneCountInString(*field) > 500 {
			problem(w, 422, "invalid_profile", "هر فیلد حداکثر ۵۰۰ نویسه است.")
			return
		}
	}
	if profile.Name == "" || !publicProfileURL(profile.Logo) || !publicProfileURL(profile.Favicon) || !publicProfileURL(profile.Social) ||
		!publicProfileURL(profile.GalleryImage) || !publicProfileURL(profile.GuideImage) {
		problem(w, 422, "invalid_profile", "نام فروشگاه و نشانی‌های HTTPS یا مسیرهای داخلی را بررسی کنید.")
		return
	}
	if utf8.RuneCountInString(profile.AnnouncementText) > 160 ||
		utf8.RuneCountInString(profile.AnnouncementLinkLabel) > 80 ||
		(profile.AnnouncementLinkLabel == "") != (profile.AnnouncementLinkHref == "") ||
		!publicProfileURL(profile.AnnouncementLinkHref) {
		problem(w, 422, "invalid_announcement", "متن اطلاعیه و عنوان و نشانی پیوند را بررسی کنید.")
		return
	}
	if (profile.FooterMobile != "" && !publicPhonePattern.MatchString(profile.FooterMobile)) ||
		(profile.FooterLandline != "" && !publicPhonePattern.MatchString(profile.FooterLandline)) {
		problem(w, 422, "invalid_footer_phone", "شماره تلفن پاورقی را با کد کشور وارد کنید، مثل ‎+989122635350.")
		return
	}
	if (profile.EnamadID != "" || profile.EnamadCode != "") &&
		(!enamadIDPattern.MatchString(profile.EnamadID) || !enamadCodePattern.MatchString(profile.EnamadCode)) {
		problem(w, 422, "invalid_enamad", "شناسه عددی و کد رسمی اینماد را با هم وارد کنید.")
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
	var revision int64
	err := s.db.QueryRow(r.Context(), `INSERT INTO store_profile(profile,revision) VALUES ($1,1)
		ON CONFLICT(singleton) DO UPDATE SET profile=EXCLUDED.profile WHERE store_profile.revision=$2 RETURNING revision`, profile, profile.Revision).Scan(&revision)
	if errors.Is(err, pgx.ErrNoRows) {
		editConflict(w)
		return
	}
	if err != nil {
		problem(w, 500, "profile_save_failed", "ذخیره شناسنامه فروشگاه انجام نشد.")
		return
	}
	profile.Revision = &revision
	write(w, 200, map[string]any{"data": profile})
}

type managedShippingMethod struct {
	PayOnDelivery bool     `json:"pay_on_delivery"`
	Code          string   `json:"code"`
	Name          string   `json:"name"`
	Price         int64    `json:"base_price_rial"`
	Active        bool     `json:"is_active"`
	FreeFrom      *int64   `json:"free_from_subtotal_rial"`
	Provinces     []string `json:"provinces"`
	DeliveryNote  string   `json:"delivery_note"`
}

var shippingMethodCode = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,39}$`)

func (s *Server) listManagedShipping(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(r.Context(), "SELECT pay_on_delivery,code,name,base_price_rial,is_active,free_from_subtotal_rial,provinces,delivery_note FROM shipping_methods ORDER BY name,code")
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
	if method.PayOnDelivery && (method.Price != 0 || method.FreeFrom != nil) {
		problem(w, 422, "invalid_pay_on_delivery", "برای پس‌کرایه هزینهٔ آنلاین باید صفر و آستانهٔ ارسال رایگان خالی باشد.")
		return
	}
	var err error
	if r.Method == http.MethodPost {
		_, err = s.db.Exec(r.Context(), `INSERT INTO shipping_methods(code,name,base_price_rial,is_active,free_from_subtotal_rial,provinces,delivery_note,pay_on_delivery) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, method.Code, method.Name, method.Price, method.Active, method.FreeFrom, method.Provinces, method.DeliveryNote, method.PayOnDelivery)
	} else {
		var tag pgconn.CommandTag
		tag, err = s.db.Exec(r.Context(), `UPDATE shipping_methods SET name=$2,base_price_rial=$3,is_active=$4,free_from_subtotal_rial=$5,provinces=$6,delivery_note=$7,pay_on_delivery=$8 WHERE code=$1`, method.Code, method.Name, method.Price, method.Active, method.FreeFrom, method.Provinces, method.DeliveryNote, method.PayOnDelivery)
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
