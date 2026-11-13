package promotions

import (
	"context"
	"errors"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrNotFound       = errors.New("promotion not found")
	ErrInvalid        = errors.New("promotion invalid")
	ErrMinimum        = errors.New("promotion minimum subtotal not met")
	ErrUsageExhausted = errors.New("promotion usage exhausted")
	ErrConflict       = errors.New("promotion conflict")
)

var codePattern = regexp.MustCompile(`^[A-Z0-9_-]{3,32}$`)

type queryer interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
	QueryRow(context.Context, string, ...any) pgx.Row
}

type Line struct {
	ProductID string
	Subtotal  int64
}

type Quote struct {
	PromotionID string `json:"-"`
	Code        string `json:"code"`
	Name        string `json:"name"`
	Kind        string `json:"kind"`
	AmountRial  int64  `json:"amount_rial"`
	TotalRial   int64  `json:"total_rial"`
}

type Promotion struct {
	ID              string    `json:"id"`
	Code            string    `json:"code"`
	Name            string    `json:"name"`
	Kind            string    `json:"kind"`
	Value           string    `json:"value"`
	MinSubtotalRial int64     `json:"min_subtotal_rial"`
	MaxDiscountRial *int64    `json:"max_discount_rial"`
	StartsAt        time.Time `json:"starts_at"`
	EndsAt          time.Time `json:"ends_at"`
	UsageLimit      *int      `json:"usage_limit"`
	PerUserLimit    *int      `json:"per_user_limit"`
	IsActive        bool      `json:"is_active"`
	Stackable       bool      `json:"stackable"`
	ProductIDs      []string  `json:"product_ids"`
	CategoryIDs     []string  `json:"category_ids"`
	Redemptions     int64     `json:"redemptions"`
}

type Service struct{ DB *pgxpool.Pool }

func New(db *pgxpool.Pool) *Service { return &Service{DB: db} }

func NormalizeCode(code string) string { return strings.ToUpper(strings.TrimSpace(code)) }

func (s *Service) Quote(ctx context.Context, userID, code string, subtotal, shipping int64, lines []Line) (Quote, error) {
	return evaluate(ctx, s.DB, userID, code, subtotal, shipping, lines, false)
}

func EvaluateForOrder(ctx context.Context, tx pgx.Tx, userID, code string, subtotal, shipping int64, lines []Line) (Quote, error) {
	return evaluate(ctx, tx, userID, code, subtotal, shipping, lines, true)
}

func evaluate(ctx context.Context, db queryer, userID, code string, subtotal, shipping int64, lines []Line, lock bool) (Quote, error) {
	code = NormalizeCode(code)
	if !codePattern.MatchString(code) || subtotal <= 0 || len(lines) == 0 {
		return Quote{}, ErrInvalid
	}
	query := `SELECT id::text,code,name,kind,min_subtotal_rial,usage_limit,per_user_limit FROM promotions WHERE upper(code)=$1 AND is_active AND starts_at<=now() AND ends_at>now()`
	if lock {
		query += ` FOR UPDATE`
	}
	var quote Quote
	var minSubtotal int64
	var usageLimit, perUserLimit *int
	if err := db.QueryRow(ctx, query, code).Scan(&quote.PromotionID, &quote.Code, &quote.Name, &quote.Kind, &minSubtotal, &usageLimit, &perUserLimit); errors.Is(err, pgx.ErrNoRows) {
		return Quote{}, ErrNotFound
	} else if err != nil {
		return Quote{}, err
	}
	if subtotal < minSubtotal {
		return Quote{}, ErrMinimum
	}
	var totalUses, userUses int
	if err := db.QueryRow(ctx, `SELECT count(*),count(*) FILTER(WHERE user_id=$2) FROM promotion_redemptions WHERE promotion_id=$1`, quote.PromotionID, userID).Scan(&totalUses, &userUses); err != nil {
		return Quote{}, err
	}
	if usageLimit != nil && totalUses >= *usageLimit || perUserLimit != nil && userUses >= *perUserLimit {
		return Quote{}, ErrUsageExhausted
	}
	productIDs := make([]string, 0, len(lines))
	amounts := make([]int64, 0, len(lines))
	for _, line := range lines {
		productIDs = append(productIDs, line.ProductID)
		amounts = append(amounts, line.Subtotal)
	}
	var eligible int64
	err := db.QueryRow(ctx, `
		WITH line AS (SELECT * FROM unnest($2::uuid[],$3::bigint[]) AS x(product_id,amount)),
		targets AS (
			SELECT EXISTS(SELECT 1 FROM promotion_products WHERE promotion_id=$1) OR EXISTS(SELECT 1 FROM promotion_categories WHERE promotion_id=$1) AS restricted
		)
		SELECT COALESCE(sum(line.amount) FILTER(WHERE NOT targets.restricted OR EXISTS(SELECT 1 FROM promotion_products pp WHERE pp.promotion_id=$1 AND pp.product_id=line.product_id) OR EXISTS(SELECT 1 FROM promotion_categories pc WHERE pc.promotion_id=$1 AND EXISTS(SELECT 1 FROM products p WHERE p.id=line.product_id AND (p.primary_category_id=pc.category_id OR EXISTS(SELECT 1 FROM product_categories pcat WHERE pcat.product_id=p.id AND pcat.category_id=pc.category_id))))),0)
		FROM line CROSS JOIN targets`, quote.PromotionID, productIDs, amounts).Scan(&eligible)
	if err != nil {
		return Quote{}, err
	}
	if eligible <= 0 {
		return Quote{}, ErrInvalid
	}
	err = db.QueryRow(ctx, `
		WITH calculated AS (
			SELECT CASE kind WHEN 'percent' THEN floor($2::numeric*value/100)::bigint WHEN 'fixed' THEN LEAST(floor(value)::bigint,$2) WHEN 'free_shipping' THEN $3 ELSE 0 END AS amount,max_discount_rial
			FROM promotions WHERE id=$1
		)
		SELECT LEAST($4,CASE WHEN max_discount_rial IS NULL THEN amount ELSE LEAST(amount,max_discount_rial) END) FROM calculated`, quote.PromotionID, eligible, shipping, subtotal+shipping).Scan(&quote.AmountRial)
	if err != nil {
		return Quote{}, err
	}
	quote.TotalRial = subtotal + shipping - quote.AmountRial
	if quote.AmountRial <= 0 {
		return Quote{}, ErrInvalid
	}
	return quote, nil
}

func Validate(input Promotion) error {
	input.Code = NormalizeCode(input.Code)
	if !codePattern.MatchString(input.Code) || strings.TrimSpace(input.Name) == "" || input.EndsAt.Before(input.StartsAt) || input.EndsAt.Equal(input.StartsAt) || input.MinSubtotalRial < 0 {
		return ErrInvalid
	}
	if input.Kind != "percent" && input.Kind != "fixed" && input.Kind != "free_shipping" {
		return ErrInvalid
	}
	value, valueErr := strconv.ParseFloat(input.Value, 64)
	if input.Kind == "free_shipping" {
		if input.Value != "0" && input.Value != "0.00" && input.Value != "" {
			return ErrInvalid
		}
	} else if valueErr != nil || value <= 0 || input.Kind == "percent" && value > 100 {
		return ErrInvalid
	}
	if input.UsageLimit != nil && *input.UsageLimit < 1 || input.PerUserLimit != nil && *input.PerUserLimit < 1 || input.MaxDiscountRial != nil && *input.MaxDiscountRial < 0 {
		return ErrInvalid
	}
	return nil
}
