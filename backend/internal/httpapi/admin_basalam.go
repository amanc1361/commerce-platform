package httpapi

import (
	"encoding/json"
	"errors"
	"html/template"
	"net/http"
	"strconv"
	"strings"

	basalamintegration "github.com/dysonkala/platform/backend/internal/basalam"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

func (s *Server) adminBasalamStatus(w http.ResponseWriter, r *http.Request) {
	status, err := s.basalam.Status(r.Context())
	if err != nil {
		problem(w, http.StatusInternalServerError, "basalam_status_failed", "دریافت وضعیت اتصال باسلام انجام نشد.")
		return
	}
	write(w, http.StatusOK, map[string]any{"data": status})
}

func (s *Server) adminBasalamOAuthStart(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	address, err := s.basalam.AuthorizationURL(r.Context(), claims.UserID)
	if errors.Is(err, basalamintegration.ErrDisabled) {
		problem(w, http.StatusConflict, "basalam_not_configured", "ابتدا Client ID، Client Secret و نشانی Callback باسلام را ذخیره کنید.")
		return
	}
	if err != nil {
		problem(w, http.StatusInternalServerError, "basalam_oauth_failed", "ساخت نشانی اتصال باسلام انجام نشد.")
		return
	}
	write(w, http.StatusOK, map[string]any{"data": map[string]string{"authorization_url": address}})
}

func (s *Server) adminBasalamRegisterWebhook(w http.ResponseWriter, r *http.Request) {
	id, err := s.basalam.RegisterWebhook(r.Context())
	if err != nil {
		problem(w, http.StatusBadGateway, "basalam_webhook_failed", err.Error())
		return
	}
	write(w, http.StatusOK, map[string]any{"data": map[string]int64{"webhook_id": id}})
}

func (s *Server) basalamOAuthCallback(w http.ResponseWriter, r *http.Request) {
	message := "اتصال باسلام با موفقیت انجام شد. می‌توانید این پنجره را ببندید."
	ok := true
	if remoteError := strings.TrimSpace(r.URL.Query().Get("error")); remoteError != "" {
		ok = false
		message = "باسلام اجازه اتصال را صادر نکرد: " + remoteError
	} else if _, err := s.basalam.CompleteOAuth(r.Context(), r.URL.Query().Get("state"), r.URL.Query().Get("code")); err != nil {
		ok = false
		message = "تکمیل اتصال باسلام انجام نشد: " + err.Error()
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	if !ok {
		w.WriteHeader(http.StatusBadRequest)
	}
	page := template.Must(template.New("oauth").Parse(`<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>اتصال باسلام</title><style>body{font-family:system-ui;background:#f6f8fa;color:#17212d;display:grid;place-items:center;min-height:100vh;margin:0}.box{background:#fff;border:1px solid #dce3e9;border-radius:16px;padding:32px;max-width:560px;box-shadow:0 18px 50px #17212d14}h1{font-size:22px;color:{{if .OK}}#08786e{{else}}#a62b2b{{end}}}p{line-height:2}</style><main class="box"><h1>{{if .OK}}اتصال برقرار شد{{else}}اتصال ناموفق بود{{end}}</h1><p>{{.Message}}</p></main><script>if(window.opener){window.opener.postMessage({source:"dysonkala-basalam-oauth",ok:{{if .OK}}true{{else}}false{{end}}},"*");{{if .OK}}setTimeout(()=>window.close(),1200);{{end}}}</script></html>`))
	_ = page.Execute(w, map[string]any{"OK": ok, "Message": message})
}

func (s *Server) basalamWebhook(w http.ResponseWriter, r *http.Request) {
	body, err := readLimitedBody(w, r, 2<<20)
	if err != nil {
		problem(w, http.StatusUnprocessableEntity, "invalid_webhook", "بدنه Webhook معتبر نیست.")
		return
	}
	created, err := s.basalam.ReceiveWebhook(r.Context(), r.Header.Get("X-Dysonkala-Webhook-Token"), r.Header, body)
	if err != nil {
		problem(w, http.StatusUnauthorized, "invalid_webhook", "Webhook باسلام تأیید نشد.")
		return
	}
	write(w, http.StatusAccepted, map[string]any{"accepted": true, "created": created})
}

func (s *Server) adminBasalamQueueSync(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ProductID string `json:"product_id"`
	}
	if r.ContentLength > 0 && json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10)).Decode(&body) != nil {
		problem(w, http.StatusUnprocessableEntity, "invalid_sync", "درخواست همگام‌سازی معتبر نیست.")
		return
	}
	var count int64 = 1
	var err error
	if strings.TrimSpace(body.ProductID) != "" {
		err = s.basalam.QueueProduct(r.Context(), strings.TrimSpace(body.ProductID))
	} else {
		count, err = s.basalam.QueueAllProducts(r.Context())
	}
	if err != nil {
		problem(w, http.StatusConflict, "basalam_sync_failed", err.Error())
		return
	}
	write(w, http.StatusAccepted, map[string]any{"data": map[string]int64{"queued": count}})
}

func (s *Server) adminBasalamSyncJobs(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(r.Context(), `SELECT j.product_id::text,p.name,j.queued_at,j.available_at,j.attempts,coalesce(j.last_error,'')
		FROM basalam_sync_jobs j JOIN products p ON p.id=j.product_id ORDER BY j.available_at,j.queued_at LIMIT 200`)
	if err != nil {
		problem(w, 500, "basalam_jobs_failed", "دریافت صف باسلام انجام نشد.")
		return
	}
	items, err := pgx.CollectRows(rows, pgx.RowToMap)
	if err != nil {
		problem(w, 500, "basalam_jobs_failed", "دریافت صف باسلام انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": items})
}

func (s *Server) adminBasalamCategories(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		rows, err := s.db.Query(r.Context(), `SELECT c.id::text,c.name,coalesce(m.basalam_category_id,0),coalesce(m.preparation_days,2),coalesce(m.package_weight_grams,500),m.updated_at
			FROM categories c LEFT JOIN basalam_category_mappings m ON m.category_id=c.id ORDER BY c.parent_id NULLS FIRST,c.position,c.name`)
		if err != nil {
			problem(w, 500, "basalam_categories_failed", "دریافت نگاشت دسته‌ها انجام نشد.")
			return
		}
		items, err := pgx.CollectRows(rows, pgx.RowToMap)
		if err != nil {
			problem(w, 500, "basalam_categories_failed", "دریافت نگاشت دسته‌ها انجام نشد.")
			return
		}
		write(w, 200, map[string]any{"data": items})
		return
	}
	var body struct {
		CategoryID        string `json:"category_id"`
		BasalamCategoryID int64  `json:"basalam_category_id"`
		PreparationDays   int    `json:"preparation_days"`
		PackageWeight     int    `json:"package_weight_grams"`
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10)).Decode(&body) != nil || body.CategoryID == "" || body.BasalamCategoryID <= 0 || body.PreparationDays < 0 || body.PackageWeight <= 0 {
		problem(w, 422, "invalid_category_mapping", "نگاشت دسته‌بندی باسلام معتبر نیست.")
		return
	}
	claims, _ := s.currentUser(r)
	_, err := s.db.Exec(r.Context(), `INSERT INTO basalam_category_mappings(category_id,basalam_category_id,preparation_days,package_weight_grams,updated_by)
		VALUES($1,$2,$3,$4,$5) ON CONFLICT(category_id) DO UPDATE SET basalam_category_id=excluded.basalam_category_id,
		preparation_days=excluded.preparation_days,package_weight_grams=excluded.package_weight_grams,updated_by=excluded.updated_by,updated_at=now()`, body.CategoryID, body.BasalamCategoryID, body.PreparationDays, body.PackageWeight, claims.UserID)
	if err != nil {
		problem(w, 422, "category_mapping_failed", "ذخیره نگاشت دسته‌بندی انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": map[string]bool{"saved": true}})
}

func (s *Server) adminBasalamRemoteCategories(w http.ResponseWriter, r *http.Request) {
	items, err := s.basalam.Categories(r.Context())
	if err != nil {
		problem(w, http.StatusBadGateway, "basalam_remote_categories_failed", err.Error())
		return
	}
	write(w, http.StatusOK, map[string]any{"data": items})
}

func (s *Server) adminBasalamAttributeMappings(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		rows, err := s.db.Query(r.Context(), `SELECT a.id::text AS attribute_id,a.name AS attribute_name,ao.id::text AS option_id,ao.label AS option_name,
			coalesce(m.basalam_property,'') AS basalam_property,coalesce(m.basalam_value,'') AS basalam_value
			FROM attributes a JOIN attribute_options ao ON ao.attribute_id=a.id
			LEFT JOIN basalam_attribute_mappings m ON m.attribute_id=a.id AND m.option_id=ao.id
			WHERE a.is_variant_axis ORDER BY a.position,a.name,ao.position,ao.label`)
		if err != nil {
			problem(w, 500, "basalam_attributes_failed", "دریافت نگاشت ویژگی‌ها انجام نشد.")
			return
		}
		items, err := pgx.CollectRows(rows, pgx.RowToMap)
		if err != nil {
			problem(w, 500, "basalam_attributes_failed", "دریافت نگاشت ویژگی‌ها انجام نشد.")
			return
		}
		write(w, 200, map[string]any{"data": items})
		return
	}
	var body struct {
		AttributeID string `json:"attribute_id"`
		OptionID    string `json:"option_id"`
		Property    string `json:"basalam_property"`
		Value       string `json:"basalam_value"`
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10)).Decode(&body) != nil {
		problem(w, 422, "invalid_attribute_mapping", "نگاشت ویژگی باسلام معتبر نیست.")
		return
	}
	body.Property = strings.TrimSpace(body.Property)
	body.Value = strings.TrimSpace(body.Value)
	if body.AttributeID == "" || body.OptionID == "" || len([]rune(body.Property)) > 100 || len([]rune(body.Value)) > 100 || (body.Property == "") != (body.Value == "") {
		problem(w, 422, "invalid_attribute_mapping", "شناسه Property و Value را با هم و حداکثر ۱۰۰ نویسه وارد کنید.")
		return
	}
	if body.Property == "" {
		_, err := s.db.Exec(r.Context(), `DELETE FROM basalam_attribute_mappings WHERE attribute_id=$1 AND option_id=$2`, body.AttributeID, body.OptionID)
		if err != nil {
			problem(w, 422, "attribute_mapping_failed", "حذف نگاشت ویژگی انجام نشد.")
			return
		}
	} else {
		claims, _ := s.currentUser(r)
		_, err := s.db.Exec(r.Context(), `INSERT INTO basalam_attribute_mappings(attribute_id,option_id,basalam_property,basalam_value,updated_by)
			VALUES($1,$2,$3,$4,$5) ON CONFLICT(attribute_id,option_id) DO UPDATE SET basalam_property=excluded.basalam_property,
			basalam_value=excluded.basalam_value,updated_by=excluded.updated_by,updated_at=now()`, body.AttributeID, body.OptionID, body.Property, body.Value, claims.UserID)
		if err != nil {
			problem(w, 422, "attribute_mapping_failed", "ذخیره نگاشت ویژگی انجام نشد.")
			return
		}
	}
	write(w, 200, map[string]any{"data": map[string]bool{"saved": true}})
}

func (s *Server) adminBasalamParcels(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(r.Context(), `SELECT basalam_parcel_id,status_id,status_title,order_id,total_items_price,payload,remote_created_at,remote_updated_at,updated_at,
		(SELECT count(*) FROM basalam_stock_lines l WHERE l.parcel_id=basalam_parcels.basalam_parcel_id AND l.issue IS NOT NULL) AS stock_issues
		FROM basalam_parcels ORDER BY coalesce(remote_updated_at,updated_at) DESC LIMIT 200`)
	if err != nil {
		problem(w, 500, "basalam_parcels_failed", "دریافت سفارش‌های باسلام انجام نشد.")
		return
	}
	items, err := pgx.CollectRows(rows, pgx.RowToMap)
	if err != nil {
		problem(w, 500, "basalam_parcels_failed", "دریافت سفارش‌های باسلام انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": items})
}

func (s *Server) adminBasalamRefreshParcels(w http.ResponseWriter, r *http.Request) {
	count, err := s.basalam.SyncParcels(r.Context())
	if err != nil {
		problem(w, http.StatusBadGateway, "basalam_parcels_failed", err.Error())
		return
	}
	write(w, 200, map[string]any{"data": map[string]int{"imported": count}})
}

func (s *Server) adminBasalamParcelAction(w http.ResponseWriter, r *http.Request) {
	parcelID, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || parcelID <= 0 {
		problem(w, 422, "invalid_parcel", "شناسه مرسوله معتبر نیست.")
		return
	}
	action := chi.URLParam(r, "action")
	if action == "preparation" {
		err = s.basalam.PrepareParcel(r.Context(), parcelID)
	} else if action == "posted" {
		var body struct {
			ShippingMethod int64  `json:"shipping_method"`
			TrackingCode   string `json:"tracking_code"`
		}
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10)).Decode(&body) != nil || body.ShippingMethod <= 0 {
			problem(w, 422, "invalid_shipment", "روش ارسال باسلام معتبر نیست.")
			return
		}
		err = s.basalam.PostParcel(r.Context(), parcelID, body.ShippingMethod, body.TrackingCode)
	} else {
		problem(w, 404, "unknown_action", "عملیات مرسوله شناخته نشد.")
		return
	}
	if err != nil {
		problem(w, http.StatusBadGateway, "basalam_parcel_action_failed", err.Error())
		return
	}
	write(w, 200, map[string]any{"data": map[string]bool{"updated": true}})
}

func readLimitedBody(w http.ResponseWriter, r *http.Request, limit int64) ([]byte, error) {
	var raw json.RawMessage
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit)).Decode(&raw)
	return raw, err
}
