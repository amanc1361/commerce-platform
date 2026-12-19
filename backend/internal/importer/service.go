package importer

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strconv"
	"strings"
	"time"

	"commerce-platform/backend/internal/stocktrace"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrJobUnavailable  = errors.New("import job is locked or already finished")
	ErrAlreadyImported = errors.New("file checksum already imported for this source")
	sourcePattern      = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{1,63}$`)
	slugPattern        = regexp.MustCompile(`^[a-z0-9]+(?:-[a-z0-9]+)*$`)
)

type MediaStore interface {
	URLForKey(string) (string, error)
}

type Service struct {
	db      *pgxpool.Pool
	staging *Staging
	media   MediaStore
}

func (s *Service) MaxBytes() int64 { return s.staging.MaxBytes() }

func (s *Service) Stage(ctx context.Context, name string, reader io.Reader) (StagedFile, error) {
	return s.staging.Save(ctx, name, reader)
}

func (s *Service) Discard(key string) error { return s.staging.Remove(key) }

func NewService(db *pgxpool.Pool, staging *Staging, media MediaStore) *Service {
	return &Service{db: db, staging: staging, media: media}
}

type Job struct {
	ID             string     `json:"id"`
	Source         string     `json:"source"`
	Format         string     `json:"format"`
	Domain         string     `json:"domain,omitempty"`
	OriginalName   string     `json:"original_name"`
	StorageKey     string     `json:"storage_key"`
	ChecksumSHA256 string     `json:"checksum_sha256"`
	SizeBytes      int64      `json:"size_bytes"`
	DryRun         bool       `json:"dry_run"`
	Status         string     `json:"status"`
	Report         Report     `json:"report"`
	ErrorMessage   string     `json:"error_message,omitempty"`
	CreatedAt      time.Time  `json:"created_at"`
	StartedAt      *time.Time `json:"started_at,omitempty"`
	FinishedAt     *time.Time `json:"finished_at,omitempty"`
}

type Count struct {
	Processed int `json:"processed"`
	Created   int `json:"created"`
	Updated   int `json:"updated"`
}

type Report struct {
	DryRun   bool             `json:"dry_run"`
	Counts   map[string]Count `json:"counts"`
	Issues   []Issue          `json:"issues"`
	Duration int64            `json:"duration_ms"`
}

type CreateJobInput struct {
	ActorID      *string
	Source       string
	Domain       string
	OriginalName string
	DryRun       bool
	Staged       StagedFile
}

func (s *Service) CreateJob(ctx context.Context, in CreateJobInput) (Job, error) {
	in.Source = strings.ToLower(strings.TrimSpace(in.Source))
	in.Domain = strings.ToLower(strings.TrimSpace(in.Domain))
	if !sourcePattern.MatchString(in.Source) {
		return Job{}, fmt.Errorf("source must match %s", sourcePattern.String())
	}
	if in.Staged.Format == "csv" {
		if _, ok := csvSpecs[in.Domain]; !ok {
			return Job{}, fmt.Errorf("a supported domain is required for CSV")
		}
	} else {
		in.Domain = ""
	}
	if !in.DryRun {
		var exists bool
		if err := s.db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM import_jobs WHERE source=$1 AND checksum_sha256=$2 AND NOT dry_run AND status='completed')`, in.Source, in.Staged.Checksum).Scan(&exists); err != nil {
			return Job{}, err
		}
		if exists {
			return Job{}, ErrAlreadyImported
		}
	}
	var job Job
	job.Report = Report{DryRun: in.DryRun, Counts: map[string]Count{}, Issues: []Issue{}}
	err := s.db.QueryRow(ctx, `INSERT INTO import_jobs(actor_id,source,format,domain,original_name,storage_key,checksum_sha256,size_bytes,dry_run) VALUES($1,$2,$3,NULLIF($4,''),$5,$6,$7,$8,$9) RETURNING id::text,source,format,COALESCE(domain,''),original_name,storage_key,checksum_sha256,size_bytes,dry_run,status,created_at`, in.ActorID, in.Source, in.Staged.Format, in.Domain, in.OriginalName, in.Staged.Key, in.Staged.Checksum, in.Staged.Size, in.DryRun).
		Scan(&job.ID, &job.Source, &job.Format, &job.Domain, &job.OriginalName, &job.StorageKey, &job.ChecksumSHA256, &job.SizeBytes, &job.DryRun, &job.Status, &job.CreatedAt)
	return job, err
}

// Run holds the job lock until catalog writes and the final report commit together.
// A lost connection rolls back both, leaving the job available to the worker.
func (s *Service) Run(ctx context.Context, job Job) (Job, error) {
	started := time.Now()
	// Publish progress separately. A restart can recover this running marker,
	// while the transaction below owns execution and the final catalog commit.
	tag, err := s.db.Exec(ctx, `UPDATE import_jobs SET status='running',started_at=COALESCE(started_at,now())
        WHERE id=(SELECT id FROM import_jobs WHERE id=$1 AND status IN ('pending','running') FOR UPDATE SKIP LOCKED)`, job.ID)
	if err != nil {
		return job, err
	}
	if tag.RowsAffected() == 0 {
		return job, ErrJobUnavailable
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return job, err
	}
	defer tx.Rollback(context.Background())
	err = tx.QueryRow(ctx, `SELECT source,format,COALESCE(domain,''),storage_key,dry_run,checksum_sha256
        FROM import_jobs WHERE id=$1 AND status IN ('pending','running')
        FOR UPDATE SKIP LOCKED`, job.ID).Scan(&job.Source, &job.Format, &job.Domain, &job.StorageKey, &job.DryRun, &job.ChecksumSHA256)
	if errors.Is(err, pgx.ErrNoRows) {
		return job, ErrJobUnavailable
	}
	if err != nil {
		return job, err
	}
	// Serialize imports of a source, including CLI invocations and duplicate files.
	if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('import:' || $1,0))`, job.Source); err != nil {
		return job, err
	}
	report := Report{DryRun: job.DryRun, Counts: map[string]Count{}, Issues: []Issue{}}
	finish := func(status, message string) (Job, error) {
		report.Duration = time.Since(started).Milliseconds()
		encoded, err := json.Marshal(report)
		if err != nil {
			return job, err
		}
		err = tx.QueryRow(ctx, `UPDATE import_jobs SET status=$2,report=$3,error_message=NULLIF($4,''),started_at=COALESCE(started_at,$5),finished_at=now() WHERE id=$1 RETURNING finished_at`, job.ID, status, json.RawMessage(encoded), message, started).Scan(&job.FinishedAt)
		if err != nil {
			return job, err
		}
		if err = tx.Commit(ctx); err != nil {
			return job, err
		}
		job.Status, job.Report, job.ErrorMessage = status, report, message
		return job, nil
	}
	if !job.DryRun {
		var exists bool
		if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM import_jobs WHERE source=$1 AND checksum_sha256=$2 AND NOT dry_run AND status='completed')`, job.Source, job.ChecksumSHA256).Scan(&exists); err != nil {
			return job, err
		}
		if exists {
			return finish("failed", ErrAlreadyImported.Error())
		}
	}
	file, err := s.staging.Open(job.StorageKey)
	if err != nil {
		updated, finishErr := finish("failed", err.Error())
		return updated, errors.Join(err, finishErr)
	}
	defer file.Close()
	var records []Record
	if job.Format == "json" {
		records, report.Issues, err = ParseJSON(file)
	} else {
		records, report.Issues, err = ParseCSV(job.Domain, file)
	}
	if err != nil {
		updated, finishErr := finish("failed", err.Error())
		return updated, errors.Join(err, finishErr)
	}
	if hasErrors(report.Issues) {
		return finish("failed", "validation failed")
	}
	if _, err = tx.Exec(ctx, "SAVEPOINT import_data"); err != nil {
		return job, err
	}
	for _, record := range records {
		created, applyErr := s.apply(ctx, tx, job.Source, record)
		count := report.Counts[record.Domain]
		count.Processed++
		if created {
			count.Created++
		} else {
			count.Updated++
		}
		report.Counts[record.Domain] = count
		if applyErr != nil {
			report.Issues = append(report.Issues, Issue{Level: "error", Domain: record.Domain, Row: record.Row, Message: applyErr.Error()})
			if _, err = tx.Exec(ctx, "ROLLBACK TO SAVEPOINT import_data"); err != nil {
				return job, err
			}
			return finish("failed", "import transaction rolled back")
		}
	}
	if job.DryRun {
		if _, err = tx.Exec(ctx, "ROLLBACK TO SAVEPOINT import_data"); err != nil {
			return job, err
		}
	}
	return finish("completed", "")
}

func (s *Service) ListJobs(ctx context.Context, limit int) ([]Job, error) {
	if limit < 1 || limit > 100 {
		limit = 30
	}
	rows, err := s.db.Query(ctx, `SELECT id::text,source,format,COALESCE(domain,''),original_name,storage_key,checksum_sha256,size_bytes,dry_run,status,report,COALESCE(error_message,''),created_at,started_at,finished_at FROM import_jobs ORDER BY created_at DESC,id DESC LIMIT $1`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	jobs := []Job{}
	for rows.Next() {
		var job Job
		var reportBytes []byte
		if err = rows.Scan(&job.ID, &job.Source, &job.Format, &job.Domain, &job.OriginalName, &job.StorageKey, &job.ChecksumSHA256, &job.SizeBytes, &job.DryRun, &job.Status, &reportBytes, &job.ErrorMessage, &job.CreatedAt, &job.StartedAt, &job.FinishedAt); err != nil {
			return nil, err
		}
		job.Report = Report{DryRun: job.DryRun, Counts: map[string]Count{}, Issues: []Issue{}}
		_ = json.Unmarshal(reportBytes, &job.Report)
		jobs = append(jobs, job)
	}
	return jobs, rows.Err()
}

func (s *Service) apply(ctx context.Context, tx pgx.Tx, source string, record Record) (bool, error) {
	switch record.Domain {
	case "sheet_updates":
		return applySheetUpdate(ctx, tx, record.Values["update_json"])
	case "brands":
		return applyBrand(ctx, tx, source, record.Values)
	case "categories":
		return applyCategory(ctx, tx, source, record.Values)
	case "attributes":
		return applyAttribute(ctx, tx, source, record.Values)
	case "attribute_options":
		return applyAttributeOption(ctx, tx, source, record.Values)
	case "products":
		return applyProduct(ctx, tx, source, record.Values)
	case "variants":
		return applyVariant(ctx, tx, source, record.Values)
	case "prices":
		return applyPrice(ctx, tx, record.Values)
	case "inventory":
		return applyInventory(ctx, tx, record.Values)
	case "media":
		return s.applyMedia(ctx, tx, source, record.Values)
	default:
		return false, fmt.Errorf("unsupported domain %q", record.Domain)
	}
}

func applyBrand(ctx context.Context, tx pgx.Tx, source string, values map[string]string) (bool, error) {
	externalID, slug, name := clean(values["external_id"]), clean(values["slug"]), clean(values["name"])
	if externalID == "" || !slugPattern.MatchString(slug) || name == "" {
		return false, errors.New("external_id, valid slug and name are required")
	}
	if err := validateManagedURL(values["logo_url"]); err != nil {
		return false, fmt.Errorf("logo_url: %w", err)
	}
	var id string
	var inserted bool
	err := tx.QueryRow(ctx, `INSERT INTO brands(slug,name,description,logo_url) VALUES($1,$2,NULLIF($3,''),NULLIF($4,'')) ON CONFLICT(slug) DO UPDATE SET name=excluded.name,description=excluded.description,logo_url=excluded.logo_url RETURNING id::text,(xmax=0)`, slug, name, clean(values["description"]), clean(values["logo_url"])).Scan(&id, &inserted)
	if err == nil {
		err = bindRef(ctx, tx, source, "brand", externalID, id)
	}
	return inserted, err
}

func applyCategory(ctx context.Context, tx pgx.Tx, source string, values map[string]string) (bool, error) {
	externalID, slug, name := clean(values["external_id"]), clean(values["slug"]), clean(values["name"])
	if externalID == "" || !slugPattern.MatchString(slug) || name == "" {
		return false, errors.New("external_id, valid slug and name are required")
	}
	if err := validateManagedURL(values["image_url"]); err != nil {
		return false, fmt.Errorf("image_url: %w", err)
	}
	parent, err := optionalRef(ctx, tx, source, "category", values["parent_external_id"])
	if err != nil {
		return false, fmt.Errorf("parent_external_id: %w", err)
	}
	position, err := intValue(values, "position", 0, 0)
	if err != nil {
		return false, err
	}
	active, err := boolValue(values, "is_active", true)
	if err != nil {
		return false, err
	}
	featured, err := boolValue(values, "is_featured", false)
	if err != nil {
		return false, err
	}
	var id string
	var inserted bool
	err = tx.QueryRow(ctx, `INSERT INTO categories(parent_id,slug,name,description,image_url,position,is_active,is_featured) VALUES($1,$2,$3,NULLIF($4,''),NULLIF($5,''),$6,$7,$8) ON CONFLICT(slug) DO UPDATE SET parent_id=excluded.parent_id,name=excluded.name,description=excluded.description,image_url=excluded.image_url,position=excluded.position,is_active=excluded.is_active,is_featured=excluded.is_featured RETURNING id::text,(xmax=0)`, parent, slug, name, clean(values["description"]), clean(values["image_url"]), position, active, featured).Scan(&id, &inserted)
	if err == nil {
		err = bindRef(ctx, tx, source, "category", externalID, id)
	}
	return inserted, err
}

func applyAttribute(ctx context.Context, tx pgx.Tx, source string, values map[string]string) (bool, error) {
	externalID, code, name, dataType := clean(values["external_id"]), clean(values["code"]), clean(values["name"]), clean(values["data_type"])
	if externalID == "" || !slugPattern.MatchString(code) || name == "" || !oneOf(dataType, "text", "number", "boolean", "option") {
		return false, errors.New("external_id, valid code, name and data_type are required")
	}
	filterable, err := boolValue(values, "is_filterable", false)
	if err != nil {
		return false, err
	}
	variantAxis, err := boolValue(values, "is_variant_axis", false)
	if err != nil {
		return false, err
	}
	if variantAxis && dataType != "option" {
		return false, errors.New("variant axis must use option data_type")
	}
	position, err := intValue(values, "position", 0, 0)
	if err != nil {
		return false, err
	}
	var id string
	var inserted bool
	err = tx.QueryRow(ctx, `INSERT INTO attributes(code,name,data_type,unit,is_filterable,is_variant_axis,position) VALUES($1,$2,$3,NULLIF($4,''),$5,$6,$7) ON CONFLICT(code) DO UPDATE SET name=excluded.name,data_type=excluded.data_type,unit=excluded.unit,is_filterable=excluded.is_filterable,is_variant_axis=excluded.is_variant_axis,position=excluded.position RETURNING id::text,(xmax=0)`, code, name, dataType, clean(values["unit"]), filterable, variantAxis, position).Scan(&id, &inserted)
	if err == nil {
		err = bindRef(ctx, tx, source, "attribute", externalID, id)
	}
	return inserted, err
}

func applyAttributeOption(ctx context.Context, tx pgx.Tx, source string, values map[string]string) (bool, error) {
	externalID, label, value := clean(values["external_id"]), clean(values["label"]), clean(values["value"])
	if externalID == "" || label == "" || value == "" {
		return false, errors.New("external_id, label and value are required")
	}
	attributeID, err := requireRef(ctx, tx, source, "attribute", values["attribute_external_id"])
	if err != nil {
		return false, fmt.Errorf("attribute_external_id: %w", err)
	}
	position, err := intValue(values, "position", 0, 0)
	if err != nil {
		return false, err
	}
	var id string
	var inserted bool
	err = tx.QueryRow(ctx, `INSERT INTO attribute_options(attribute_id,label,value,position) VALUES($1,$2,$3,$4) ON CONFLICT(attribute_id,value) DO UPDATE SET label=excluded.label,position=excluded.position RETURNING id::text,(xmax=0)`, attributeID, label, value, position).Scan(&id, &inserted)
	if err == nil {
		err = bindRef(ctx, tx, source, "attribute_option", externalID, id)
	}
	return inserted, err
}

func applyProduct(ctx context.Context, tx pgx.Tx, source string, values map[string]string) (bool, error) {
	externalID, slug, name := clean(values["external_id"]), clean(values["slug"]), clean(values["name"])
	state := clean(values["state"])
	if state == "" {
		state = "draft"
	}
	if externalID == "" || !slugPattern.MatchString(slug) || name == "" || !oneOf(state, "draft", "active", "archived") {
		return false, errors.New("external_id, valid slug, name and state are required")
	}
	brandID, err := optionalRef(ctx, tx, source, "brand", values["brand_external_id"])
	if err != nil {
		return false, fmt.Errorf("brand_external_id: %w", err)
	}
	primaryCategoryID, err := optionalRef(ctx, tx, source, "category", values["primary_category_external_id"])
	if err != nil {
		return false, fmt.Errorf("primary_category_external_id: %w", err)
	}
	if direct := clean(values["primary_category_id"]); direct != "" {
		if values["create_only"] != "true" || values["primary_category_external_id"] != "" {
			return false, errors.New("انتخاب دستهٔ مستقیم فقط برای ساخت پیش‌نویس جدید مجاز است")
		}
		var found string
		if err = tx.QueryRow(ctx, "SELECT id::text FROM categories WHERE id=$1 FOR SHARE", direct).Scan(&found); err != nil {
			return false, errors.New("دستهٔ انتخاب‌شده پیدا نشد")
		}
		primaryCategoryID = &found
	}
	var id string
	var inserted bool
	if values["create_only"] == "true" {
		err = tx.QueryRow(ctx, `INSERT INTO products(slug,name,model,brand_id,primary_category_id,short_description,description,state,published_at) VALUES($1,$2,NULLIF($3,''),$4,$5,NULLIF($6,''),NULLIF($7,''),$8::product_state,CASE WHEN $8::text='active' THEN now() END) ON CONFLICT(slug) DO NOTHING RETURNING id::text,(xmax=0)`, slug, name, clean(values["model"]), brandID, primaryCategoryID, clean(values["short_description"]), clean(values["description"]), state).Scan(&id, &inserted)
		if errors.Is(err, pgx.ErrNoRows) {
			return false, errors.New("نشانی محصول تکراری است")
		}
	} else {
		err = tx.QueryRow(ctx, `INSERT INTO products(slug,name,model,brand_id,primary_category_id,short_description,description,state,published_at) VALUES($1,$2,NULLIF($3,''),$4,$5,NULLIF($6,''),NULLIF($7,''),$8::product_state,CASE WHEN $8::text='active' THEN now() END) ON CONFLICT(slug) DO UPDATE SET name=excluded.name,model=excluded.model,brand_id=excluded.brand_id,primary_category_id=excluded.primary_category_id,short_description=excluded.short_description,description=excluded.description,state=excluded.state,published_at=CASE WHEN excluded.state='active' THEN COALESCE(products.published_at,now()) ELSE products.published_at END,updated_at=now() RETURNING id::text,(xmax=0)`, slug, name, clean(values["model"]), brandID, primaryCategoryID, clean(values["short_description"]), clean(values["description"]), state).Scan(&id, &inserted)
	}
	if err != nil {
		return false, err
	}
	if err = bindRef(ctx, tx, source, "product", externalID, id); err != nil {
		return false, err
	}
	categoryExternalIDs := splitList(values["category_external_ids"])
	if primary := clean(values["primary_category_external_id"]); primary != "" && !containsString(categoryExternalIDs, primary) {
		categoryExternalIDs = append(categoryExternalIDs, primary)
	}
	if _, err = tx.Exec(ctx, `DELETE FROM product_categories WHERE product_id=$1`, id); err != nil {
		return false, err
	}
	for _, categoryExternalID := range categoryExternalIDs {
		categoryID, refErr := requireRef(ctx, tx, source, "category", categoryExternalID)
		if refErr != nil {
			return false, fmt.Errorf("category_external_ids: %w", refErr)
		}
		if _, err = tx.Exec(ctx, `INSERT INTO product_categories(product_id,category_id) VALUES($1,$2)`, id, categoryID); err != nil {
			return false, err
		}
	}
	if values["primary_category_id"] != "" {
		if _, err = tx.Exec(ctx, "INSERT INTO product_categories(product_id,category_id) VALUES($1,$2) ON CONFLICT DO NOTHING", id, primaryCategoryID); err != nil {
			return false, err
		}
	}
	if raw, present := values["attributes_json"]; present && clean(raw) != "" {
		if err = replaceProductAttributes(ctx, tx, id, raw); err != nil {
			return false, fmt.Errorf("attributes_json: %w", err)
		}
	}
	return inserted, nil
}

func applyVariant(ctx context.Context, tx pgx.Tx, source string, values map[string]string) (bool, error) {
	productID, err := requireRef(ctx, tx, source, "product", values["product_external_id"])
	if err != nil {
		return false, fmt.Errorf("product_external_id: %w", err)
	}
	sku, title := clean(values["sku"]), clean(values["title"])
	if sku == "" || title == "" {
		return false, errors.New("sku and title are required")
	}
	active, err := boolValue(values, "is_active", true)
	if err != nil {
		return false, err
	}
	weight, err := optionalInt(values["weight_grams"], 0)
	if err != nil {
		return false, fmt.Errorf("weight_grams: %w", err)
	}
	var id string
	var inserted bool
	if values["create_only"] == "true" {
		err = tx.QueryRow(ctx, `INSERT INTO product_variants(product_id,sku,title,barcode,is_active,weight_grams) VALUES($1,$2,$3,NULLIF($4,''),$5,$6) ON CONFLICT(sku) DO NOTHING RETURNING id::text,(xmax=0)`, productID, sku, title, clean(values["barcode"]), active, weight).Scan(&id, &inserted)
		if errors.Is(err, pgx.ErrNoRows) {
			return false, errors.New("کد کالا تکراری است")
		}
	} else {
		err = tx.QueryRow(ctx, `INSERT INTO product_variants(product_id,sku,title,barcode,is_active,weight_grams) VALUES($1,$2,$3,NULLIF($4,''),$5,$6) ON CONFLICT(sku) DO UPDATE SET product_id=excluded.product_id,title=excluded.title,barcode=excluded.barcode,is_active=excluded.is_active,weight_grams=excluded.weight_grams RETURNING id::text,(xmax=0)`, productID, sku, title, clean(values["barcode"]), active, weight).Scan(&id, &inserted)
	}
	if err != nil {
		return false, err
	}
	if raw := clean(values["options_json"]); raw != "" && raw != "{}" {
		if err = replaceVariantOptions(ctx, tx, id, raw); err != nil {
			return false, fmt.Errorf("options_json: %w", err)
		}
	}
	if values["create_only"] == "true" {
		if err = attachSheetOptions(ctx, tx, id, values); err != nil {
			return false, err
		}
	}
	return inserted, nil
}

func applyPrice(ctx context.Context, tx pgx.Tx, values map[string]string) (bool, error) {
	variantID, err := variantBySKU(ctx, tx, values["sku"])
	if err != nil {
		return false, err
	}
	price, err := int64Value(values, "price_rial", 0)
	if err != nil {
		return false, err
	}
	compare, err := optionalInt64(values["compare_at_rial"], 0)
	if err != nil || (compare != nil && *compare < price) {
		return false, errors.New("compare_at_rial must be empty or at least price_rial")
	}
	var oldPrice, oldCompare *int64
	queryErr := tx.QueryRow(ctx, `SELECT price_rial,compare_at_rial FROM variant_prices WHERE variant_id=$1`, variantID).Scan(&oldPrice, &oldCompare)
	created := errors.Is(queryErr, pgx.ErrNoRows)
	if queryErr != nil && !created {
		return false, queryErr
	}
	_, err = tx.Exec(ctx, `INSERT INTO variant_prices(variant_id,price_rial,compare_at_rial) VALUES($1,$2,$3) ON CONFLICT(variant_id) DO UPDATE SET price_rial=excluded.price_rial,compare_at_rial=excluded.compare_at_rial,updated_at=now()`, variantID, price, compare)
	if err == nil && (created || oldPrice == nil || *oldPrice != price || !sameOptionalInt64(oldCompare, compare)) {
		_, err = tx.Exec(ctx, `INSERT INTO price_history(variant_id,price_rial,compare_at_rial) VALUES($1,$2,$3)`, variantID, price, compare)
	}
	return created, err
}

func applyInventory(ctx context.Context, tx pgx.Tx, values map[string]string) (bool, error) {
	variantID, err := variantBySKU(ctx, tx, values["sku"])
	if err != nil {
		return false, err
	}
	if err := stocktrace.RequireManualStock(ctx, tx, variantID); err != nil {
		return false, err
	}
	onHand, err := intValue(values, "on_hand", 0, 0)
	if err != nil {
		return false, err
	}
	var oldOnHand, reserved int
	queryErr := tx.QueryRow(ctx, `SELECT on_hand,reserved FROM inventory WHERE variant_id=$1 FOR UPDATE`, variantID).Scan(&oldOnHand, &reserved)
	created := errors.Is(queryErr, pgx.ErrNoRows)
	if queryErr != nil && !created {
		return false, queryErr
	}
	if onHand < reserved {
		return false, fmt.Errorf("on_hand cannot be lower than reserved quantity %d", reserved)
	}
	_, err = tx.Exec(ctx, `INSERT INTO inventory(variant_id,on_hand) VALUES($1,$2) ON CONFLICT(variant_id) DO UPDATE SET on_hand=excluded.on_hand,updated_at=now()`, variantID, onHand)
	if err == nil && oldOnHand != onHand {
		_, err = tx.Exec(ctx, `INSERT INTO inventory_movements(variant_id,delta,reason) VALUES($1,$2,'catalog_import')`, variantID, onHand-oldOnHand)
	}
	return created, err
}

func (s *Service) applyMedia(ctx context.Context, tx pgx.Tx, source string, values map[string]string) (bool, error) {
	productID, err := requireRef(ctx, tx, source, "product", values["product_external_id"])
	if err != nil {
		return false, fmt.Errorf("product_external_id: %w", err)
	}
	kind, mediaKey := clean(values["kind"]), clean(values["media_key"])
	if !oneOf(kind, "image", "video", "document") || mediaKey == "" {
		return false, errors.New("valid kind and media_key are required")
	}
	url, err := s.media.URLForKey(mediaKey)
	if err != nil {
		return false, fmt.Errorf("media_key: %w", err)
	}
	var variantID any
	if sku := clean(values["sku"]); sku != "" {
		id, variantErr := variantBySKU(ctx, tx, sku)
		if variantErr != nil {
			return false, variantErr
		}
		variantID = id
	}
	position, err := intValue(values, "position", 0, 0)
	if err != nil {
		return false, err
	}
	primary, err := boolValue(values, "is_primary", false)
	if err != nil {
		return false, err
	}
	if primary && variantID == nil && kind == "image" {
		if _, err = tx.Exec(ctx, `UPDATE product_media SET is_primary=false WHERE product_id=$1 AND variant_id IS NULL AND kind='image'`, productID); err != nil {
			return false, err
		}
	}
	var existingID string
	queryErr := tx.QueryRow(ctx, `SELECT id::text FROM product_media WHERE product_id=$1 AND variant_id IS NOT DISTINCT FROM $2::uuid AND kind=$3 AND url=$4`, productID, variantID, kind, url).Scan(&existingID)
	created := errors.Is(queryErr, pgx.ErrNoRows)
	if queryErr != nil && !created {
		return false, queryErr
	}
	if created {
		_, err = tx.Exec(ctx, `INSERT INTO product_media(product_id,variant_id,kind,url,alt,mime_type,position,is_primary) VALUES($1,$2,$3,$4,$5,NULLIF($6,''),$7,$8)`, productID, variantID, kind, url, clean(values["alt"]), clean(values["mime_type"]), position, primary)
	} else {
		_, err = tx.Exec(ctx, `UPDATE product_media SET alt=$2,mime_type=NULLIF($3,''),position=$4,is_primary=$5 WHERE id=$1`, existingID, clean(values["alt"]), clean(values["mime_type"]), position, primary)
	}
	return created, err
}

func replaceProductAttributes(ctx context.Context, tx pgx.Tx, productID, raw string) error {
	decoder := json.NewDecoder(strings.NewReader(raw))
	decoder.UseNumber()
	values := map[string]any{}
	if err := decoder.Decode(&values); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM product_attribute_values WHERE product_id=$1`, productID); err != nil {
		return err
	}
	for code, value := range values {
		var attributeID, dataType string
		if err := tx.QueryRow(ctx, `SELECT id::text,data_type FROM attributes WHERE code=$1`, code).Scan(&attributeID, &dataType); err != nil {
			return fmt.Errorf("attribute %q not found", code)
		}
		switch dataType {
		case "text":
			_, err := tx.Exec(ctx, `INSERT INTO product_attribute_values(product_id,attribute_id,text_value) VALUES($1,$2,$3)`, productID, attributeID, fmt.Sprint(value))
			if err != nil {
				return err
			}
		case "number":
			number, err := strconv.ParseFloat(fmt.Sprint(value), 64)
			if err != nil {
				return fmt.Errorf("attribute %q must be numeric", code)
			}
			if _, err = tx.Exec(ctx, `INSERT INTO product_attribute_values(product_id,attribute_id,numeric_value) VALUES($1,$2,$3)`, productID, attributeID, number); err != nil {
				return err
			}
		case "boolean":
			boolean, err := strconv.ParseBool(fmt.Sprint(value))
			if err != nil {
				return fmt.Errorf("attribute %q must be boolean", code)
			}
			if _, err = tx.Exec(ctx, `INSERT INTO product_attribute_values(product_id,attribute_id,bool_value) VALUES($1,$2,$3)`, productID, attributeID, boolean); err != nil {
				return err
			}
		case "option":
			var optionID string
			if err := tx.QueryRow(ctx, `SELECT id::text FROM attribute_options WHERE attribute_id=$1 AND value=$2`, attributeID, fmt.Sprint(value)).Scan(&optionID); err != nil {
				return fmt.Errorf("option %q for attribute %q not found", value, code)
			}
			if _, err := tx.Exec(ctx, `INSERT INTO product_attribute_values(product_id,attribute_id,option_id) VALUES($1,$2,$3)`, productID, attributeID, optionID); err != nil {
				return err
			}
		}
	}
	return nil
}

func replaceVariantOptions(ctx context.Context, tx pgx.Tx, variantID, raw string) error {
	values := map[string]string{}
	if err := json.Unmarshal([]byte(raw), &values); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM variant_attribute_values WHERE variant_id=$1`, variantID); err != nil {
		return err
	}
	for code, value := range values {
		var attributeID, optionID string
		err := tx.QueryRow(ctx, `SELECT a.id::text,o.id::text FROM attributes a JOIN attribute_options o ON o.attribute_id=a.id WHERE a.code=$1 AND a.is_variant_axis AND o.value=$2`, code, value).Scan(&attributeID, &optionID)
		if err != nil {
			return fmt.Errorf("variant option %s=%s not found", code, value)
		}
		if _, err = tx.Exec(ctx, `INSERT INTO variant_attribute_values(variant_id,attribute_id,option_id) VALUES($1,$2,$3)`, variantID, attributeID, optionID); err != nil {
			return err
		}
	}
	return nil
}

func bindRef(ctx context.Context, tx pgx.Tx, source, entityType, externalID, entityID string) error {
	_, err := tx.Exec(ctx, `INSERT INTO import_external_refs(source,entity_type,external_id,entity_id) VALUES($1,$2,$3,$4) ON CONFLICT(source,entity_type,external_id) DO UPDATE SET entity_id=excluded.entity_id,updated_at=now()`, source, entityType, externalID, entityID)
	return err
}

func requireRef(ctx context.Context, tx pgx.Tx, source, entityType, externalID string) (string, error) {
	externalID = clean(externalID)
	if externalID == "" {
		return "", errors.New("external reference is required")
	}
	var id string
	if err := tx.QueryRow(ctx, `SELECT entity_id::text FROM import_external_refs WHERE source=$1 AND entity_type=$2 AND external_id=$3`, source, entityType, externalID).Scan(&id); err != nil {
		return "", fmt.Errorf("reference %q not found", externalID)
	}
	return id, nil
}

func optionalRef(ctx context.Context, tx pgx.Tx, source, entityType, externalID string) (any, error) {
	if clean(externalID) == "" {
		return nil, nil
	}
	return requireRef(ctx, tx, source, entityType, externalID)
}

func variantBySKU(ctx context.Context, tx pgx.Tx, sku string) (string, error) {
	var id string
	if err := tx.QueryRow(ctx, `SELECT id::text FROM product_variants WHERE sku=$1`, clean(sku)).Scan(&id); err != nil {
		return "", fmt.Errorf("variant SKU %q not found", clean(sku))
	}
	return id, nil
}

func validateManagedURL(value string) error {
	value = clean(value)
	if value == "" || strings.HasPrefix(value, "/media/") {
		return nil
	}
	return errors.New("only local /media/ URLs are allowed")
}

func boolValue(values map[string]string, field string, fallback bool) (bool, error) {
	raw := clean(values[field])
	if raw == "" {
		return fallback, nil
	}
	value, err := strconv.ParseBool(raw)
	if err != nil {
		return false, fmt.Errorf("%s must be true or false", field)
	}
	return value, nil
}

func intValue(values map[string]string, field string, fallback, minimum int) (int, error) {
	raw := clean(values[field])
	if raw == "" {
		return fallback, nil
	}
	value, err := strconv.Atoi(raw)
	if err != nil || value < minimum {
		return 0, fmt.Errorf("%s must be an integer >= %d", field, minimum)
	}
	return value, nil
}

func int64Value(values map[string]string, field string, minimum int64) (int64, error) {
	value, err := strconv.ParseInt(clean(values[field]), 10, 64)
	if err != nil || value < minimum {
		return 0, fmt.Errorf("%s must be an integer >= %d", field, minimum)
	}
	return value, nil
}

func optionalInt(raw string, minimum int) (*int, error) {
	if clean(raw) == "" {
		return nil, nil
	}
	value, err := strconv.Atoi(clean(raw))
	if err != nil || value < minimum {
		return nil, fmt.Errorf("must be an integer >= %d", minimum)
	}
	return &value, nil
}

func optionalInt64(raw string, minimum int64) (*int64, error) {
	if clean(raw) == "" {
		return nil, nil
	}
	value, err := strconv.ParseInt(clean(raw), 10, 64)
	if err != nil || value < minimum {
		return nil, fmt.Errorf("must be an integer >= %d", minimum)
	}
	return &value, nil
}

func clean(value string) string                 { return strings.TrimSpace(value) }
func oneOf(value string, values ...string) bool { return containsString(values, value) }
func containsString(values []string, wanted string) bool {
	for _, value := range values {
		if value == wanted {
			return true
		}
	}
	return false
}
func splitList(value string) []string {
	parts := strings.Split(value, ";")
	result := []string{}
	seen := map[string]bool{}
	for _, part := range parts {
		part = clean(part)
		if part != "" && !seen[part] {
			seen[part] = true
			result = append(result, part)
		}
	}
	return result
}
func sameOptionalInt64(a, b *int64) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}
