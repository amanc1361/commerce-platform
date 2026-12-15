package promotions

import (
	"context"
	"errors"
	"math"
	"sort"

	"github.com/jackc/pgx/v5"
)

// A complete set contains one unit of every selected product. Extra units and
// unrelated products remain at their normal price. Prefer cheaper variants when
// only part of a product's quantity belongs to complete sets.
func bundleSubtotal(required []string, lines []Line) (int64, int64) {
	if len(required) < 2 {
		return 0, 0
	}
	grouped := map[string][]Line{}
	for _, line := range lines {
		if line.Quantity > 0 && line.Subtotal > 0 && line.Subtotal%int64(line.Quantity) == 0 {
			grouped[line.ProductID] = append(grouped[line.ProductID], line)
		}
	}
	sets := int64(math.MaxInt64)
	for _, id := range required {
		var quantity int64
		for _, line := range grouped[id] {
			if quantity > math.MaxInt64-int64(line.Quantity) {
				return 0, 0
			}
			quantity += int64(line.Quantity)
		}
		if quantity < sets {
			sets = quantity
		}
	}
	if sets == 0 || sets == math.MaxInt64 {
		return 0, 0
	}
	var subtotal int64
	for _, id := range required {
		entries := grouped[id]
		sort.Slice(entries, func(i, j int) bool {
			return entries[i].Subtotal/int64(entries[i].Quantity) < entries[j].Subtotal/int64(entries[j].Quantity)
		})
		remaining := sets
		for _, line := range entries {
			count := int64(line.Quantity)
			if count > remaining {
				count = remaining
			}
			unit := line.Subtotal / int64(line.Quantity)
			if count > 0 && unit > (math.MaxInt64-subtotal)/count {
				return 0, 0
			}
			subtotal += unit * count
			remaining -= count
			if remaining == 0 {
				break
			}
		}
	}
	return subtotal, sets
}

func bestQuote(ctx context.Context, db queryer, userID, code string, subtotal, shipping int64, lines []Line, lock bool) (Quote, error) {
	if subtotal < 0 || shipping < 0 || subtotal > math.MaxInt64-shipping {
		return Quote{}, ErrInvalid
	}
	requested := NormalizeCode(code)
	if requested != "" && !codePattern.MatchString(requested) {
		return Quote{}, ErrInvalid
	}
	best := Quote{Kind: "none", TotalRial: subtotal + shipping}
	eligibleIDs := []string{}
	seen := map[string]bool{}
	for _, line := range lines {
		if line.Quantity > 0 && !seen[line.ProductID] {
			eligibleIDs = append(eligibleIDs, line.ProductID)
			seen[line.ProductID] = true
		}
	}
	query := `SELECT code FROM promotions WHERE is_bundle AND is_active AND starts_at<=now() AND ends_at>now() AND bundle_product_count=(SELECT count(*) FROM promotion_products pp WHERE pp.promotion_id=promotions.id) AND NOT EXISTS(SELECT 1 FROM promotion_products pp WHERE pp.promotion_id=promotions.id AND NOT (pp.product_id=ANY($1::uuid[]))) ORDER BY id`
	if lock {
		query += ` FOR UPDATE`
	}
	rows, err := db.Query(ctx, query, eligibleIDs)
	if err != nil {
		return Quote{}, err
	}
	codes := []string{}
	for rows.Next() {
		var candidate string
		if err = rows.Scan(&candidate); err != nil {
			rows.Close()
			return Quote{}, err
		}
		codes = append(codes, candidate)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return Quote{}, err
	}
	for _, candidate := range codes {
		quote, e := evaluate(ctx, db, userID, candidate, subtotal, shipping, lines, lock)
		if errors.Is(e, ErrNotFound) || errors.Is(e, ErrInvalid) || errors.Is(e, ErrMinimum) || errors.Is(e, ErrUsageExhausted) {
			continue
		}
		if e != nil {
			return Quote{}, e
		}
		if quote.AmountRial > best.AmountRial {
			best = quote
		}
	}
	if requested != "" {
		quote, e := evaluate(ctx, db, userID, requested, subtotal, shipping, lines, lock)
		if e != nil {
			return Quote{}, e
		}
		if quote.AmountRial > best.AmountRial {
			best = quote
		}
	}
	// Never expose or require the internal code of an automatic bundle. Keep an
	// entered coupon so order-time evaluation can compare both again.
	if best.IsBundle {
		best.Code = requested
	}
	best.TotalRial = subtotal + shipping - best.AmountRial
	return best, nil
}

func validateBundleTargets(ctx context.Context, tx pgx.Tx, input Promotion) error {
	if !input.IsBundle {
		return nil
	}
	var count int
	// Weighted quantities represent grams, not bundle units.
	err := tx.QueryRow(ctx, `SELECT count(*) FROM products p WHERE p.id=ANY($1::uuid[]) AND NOT EXISTS(SELECT 1 FROM product_variants v WHERE v.product_id=p.id AND v.sale_step_grams IS NOT NULL)`, input.ProductIDs).Scan(&count)
	if err != nil {
		return err
	}
	if count != len(input.ProductIDs) {
		return ErrInvalid
	}
	return nil
}

type BundleOffer struct {
	ID              string   `json:"id"`
	Name            string   `json:"name"`
	Kind            string   `json:"kind"`
	Value           string   `json:"value"`
	ProductIDs      []string `json:"product_ids"`
	ProductSlugs    []string `json:"product_slugs"`
	MinSubtotalRial int64    `json:"min_subtotal_rial"`
	MaxDiscountRial *int64   `json:"max_discount_rial"`
}

func (s *Service) BundleOffers(ctx context.Context, productID string) ([]BundleOffer, error) {
	rows, err := s.DB.Query(ctx, `SELECT p.id::text,p.name,p.kind,p.value::text,p.min_subtotal_rial,p.max_discount_rial,ARRAY(SELECT pp.product_id::text FROM promotion_products pp WHERE pp.promotion_id=p.id ORDER BY pp.product_id),ARRAY(SELECT pr.slug FROM promotion_products pp JOIN products pr ON pr.id=pp.product_id WHERE pp.promotion_id=p.id ORDER BY pp.product_id) FROM promotions p WHERE p.is_bundle AND p.is_active AND p.starts_at<=now() AND p.ends_at>now() AND (p.usage_limit IS NULL OR (SELECT count(*) FROM promotion_redemptions r WHERE r.promotion_id=p.id)<p.usage_limit) AND ($1='' OR EXISTS(SELECT 1 FROM promotion_products pp WHERE pp.promotion_id=p.id AND pp.product_id::text=$1)) AND p.bundle_product_count=(SELECT count(*) FROM promotion_products pp WHERE pp.promotion_id=p.id) AND NOT EXISTS(SELECT 1 FROM promotion_products pp JOIN products pr ON pr.id=pp.product_id WHERE pp.promotion_id=p.id AND pr.state<>'active') ORDER BY p.created_at DESC,p.id LIMIT 40`, productID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []BundleOffer{}
	for rows.Next() {
		var item BundleOffer
		if err = rows.Scan(&item.ID, &item.Name, &item.Kind, &item.Value, &item.MinSubtotalRial, &item.MaxDiscountRial, &item.ProductIDs, &item.ProductSlugs); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}
