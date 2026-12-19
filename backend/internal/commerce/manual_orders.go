package commerce

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"commerce-platform/backend/internal/auth"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
)

var ErrInvalidManualOrder = errors.New("invalid manual order")
var manualPostalCode = regexp.MustCompile(`^[0-9]{10}$`)

type ManualOrderItem struct {
	VariantID string `json:"variant_id"`
	Quantity  int    `json:"quantity"`
}
type ManualOrderInput struct {
	Phone          string            `json:"phone"`
	Address        Address           `json:"address"`
	Items          []ManualOrderItem `json:"items"`
	ShippingMethod string            `json:"shipping_method"`
	ShippingRial   *int64            `json:"shipping_rial"`
	DiscountRial   int64             `json:"discount_rial"`
	Note           string            `json:"note"`
}
type manualOrderRequest struct {
	actorID, hash string
	input         ManualOrderInput
}

func (in *ManualOrderInput) normalize() error {
	var err error
	in.Phone, err = auth.NormalizeIranianMobile(in.Phone)
	if err != nil {
		return ErrInvalidManualOrder
	}
	if strings.TrimSpace(in.Address.Phone) == "" {
		in.Address.Phone = in.Phone
	}
	in.Address.Phone, err = auth.NormalizeIranianMobile(in.Address.Phone)
	if err != nil {
		return ErrInvalidManualOrder
	}
	in.Address.ID = ""
	in.Address.Title = ""
	in.Address.RecipientName = strings.Join(strings.Fields(in.Address.RecipientName), " ")
	in.Address.Province = strings.TrimSpace(in.Address.Province)
	in.Address.City = strings.TrimSpace(in.Address.City)
	in.Address.Address = strings.TrimSpace(in.Address.Address)
	in.Address.PostalCode = strings.TrimSpace(in.Address.PostalCode)
	in.ShippingMethod = strings.TrimSpace(in.ShippingMethod)
	in.Note = strings.TrimSpace(in.Note)
	if len(in.Items) < 1 || len(in.Items) > 50 || in.ShippingMethod == "" || len(in.ShippingMethod) > 100 ||
		in.DiscountRial < 0 || (in.ShippingRial != nil && *in.ShippingRial < 0) ||
		in.Address.RecipientName == "" || utf8.RuneCountInString(in.Address.RecipientName) > 160 ||
		(in.ShippingMethod != "nonphysical" && in.Address.Province == "") || utf8.RuneCountInString(in.Address.Province) > 100 ||
		(in.ShippingMethod != "nonphysical" && in.Address.City == "") || utf8.RuneCountInString(in.Address.City) > 100 ||
		(in.ShippingMethod != "nonphysical" && utf8.RuneCountInString(in.Address.Address) < 5) || utf8.RuneCountInString(in.Address.Address) > 2000 ||
		(in.ShippingMethod != "nonphysical" && !manualPostalCode.MatchString(in.Address.PostalCode)) || utf8.RuneCountInString(in.Note) > 2000 {
		return ErrInvalidManualOrder
	}
	seen := map[string]bool{}
	for index, item := range in.Items {
		var id pgtype.UUID
		if err = id.Scan(item.VariantID); err != nil || !id.Valid || item.Quantity < 1 || item.Quantity > 1000000 {
			return ErrInvalidManualOrder
		}
		encoded, _ := id.Value()
		in.Items[index].VariantID = encoded.(string)
		if seen[in.Items[index].VariantID] {
			return ErrInvalidManualOrder
		}
		seen[in.Items[index].VariantID] = true
	}
	sort.Slice(in.Items, func(i, j int) bool { return in.Items[i].VariantID < in.Items[j].VariantID })
	return nil
}

func (s *Service) CreateManualOrder(ctx context.Context, actorID, key string, input ManualOrderInput) (Order, error) {
	if err := input.normalize(); err != nil {
		return Order{}, err
	}
	if actorID == "" || strings.TrimSpace(key) == "" || len(key) > 128 {
		return Order{}, ErrInvalidManualOrder
	}
	payload, _ := json.Marshal(input)
	digest := sha256.Sum256(payload)
	hash := hex.EncodeToString(digest[:])
	orderKey := "manual:" + actorID + ":" + key
	var lastErr error
	for attempt := 0; attempt < 3; attempt++ {
		var userID, storedHash string
		err := s.DB.QueryRow(ctx, `SELECT o.user_id::text,m.request_hash FROM orders o JOIN manual_orders m ON m.order_id=o.id WHERE o.idempotency_key=$1 AND m.actor_id=$2`, orderKey, actorID).Scan(&userID, &storedHash)
		if err == nil {
			if hash != storedHash {
				return Order{}, ErrConflict
			}
			return s.orderByKey(ctx, userID, orderKey)
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return Order{}, err
		}
		order, err := s.createOrder(ctx, "", "", input.ShippingMethod, "", input.Note, orderKey, "", &manualOrderRequest{actorID: actorID, hash: hash, input: input})
		if err == nil {
			return order, nil
		}
		lastErr = err
		var pgErr *pgconn.PgError
		if !errors.As(err, &pgErr) || (pgErr.Code != "40001" && pgErr.Code != "40P01" && pgErr.Code != "23505") {
			return Order{}, err
		}
	}
	return Order{}, lastErr
}

func manualCustomer(ctx context.Context, tx pgx.Tx, phone, name string) (string, error) {
	parts := strings.SplitN(name, " ", 2)
	first, last := parts[0], ""
	if len(parts) == 2 {
		last = parts[1]
	}
	first = string([]rune(first)[:min(80, len([]rune(first)))])
	last = string([]rune(last)[:min(80, len([]rune(last)))])
	var id string
	var created bool
	err := tx.QueryRow(ctx, `INSERT INTO users(phone,first_name,last_name) VALUES($1,$2,$3)
  ON CONFLICT(phone) DO UPDATE SET phone=excluded.phone WHERE users.is_active
  RETURNING id::text,(xmax=0)`, phone, first, last).Scan(&id, &created)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrConflict
	}
	if err != nil {
		return "", err
	}
	if created {
		_, err = tx.Exec(ctx, `INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code='customer'`, id)
	}
	return id, err
}

type ManualPaymentPage struct {
	ShippingPayOnDelivery bool        `json:"shipping_pay_on_delivery"`
	ID                    string      `json:"id"`
	Number                int64       `json:"number"`
	Status                string      `json:"status"`
	SubtotalRial          int64       `json:"subtotal_rial"`
	ShippingRial          int64       `json:"shipping_rial"`
	DiscountRial          int64       `json:"discount_rial"`
	TotalRial             int64       `json:"total_rial"`
	ExpiresAt             time.Time   `json:"expires_at"`
	VerificationPending   bool        `json:"verification_pending"`
	CanPay                bool        `json:"can_pay"`
	Items                 []OrderItem `json:"items"`
}

func (s *Service) ManualPaymentPage(ctx context.Context, id string) (ManualPaymentPage, error) {
	var page ManualPaymentPage
	err := s.DB.QueryRow(ctx, `SELECT o.id::text,o.number,o.status::text,o.subtotal_rial,o.shipping_rial,o.shipping_pay_on_delivery,o.discount_rial,o.total_rial,m.expires_at,
  EXISTS(SELECT 1 FROM payments WHERE order_id=o.id AND status='pending'),
  o.status='pending_payment' AND NOT EXISTS(SELECT 1 FROM payments WHERE order_id=o.id AND status='pending') AND m.expires_at>now() AND EXISTS(SELECT 1 FROM order_items i WHERE i.order_id=o.id)
  AND NOT EXISTS(SELECT 1 FROM order_items i LEFT JOIN inventory_reservations r ON r.order_item_id=i.id WHERE i.order_id=o.id AND (r.id IS NULL OR r.status<>'active' OR r.expires_at<=now()))
  FROM orders o JOIN manual_orders m ON m.order_id=o.id WHERE o.id::text=$1`, id).Scan(&page.ID, &page.Number, &page.Status, &page.SubtotalRial, &page.ShippingRial, &page.ShippingPayOnDelivery, &page.DiscountRial, &page.TotalRial, &page.ExpiresAt, &page.VerificationPending, &page.CanPay)
	if errors.Is(err, pgx.ErrNoRows) {
		return page, ErrNotFound
	}
	if err != nil {
		return page, err
	}
	rows, err := s.DB.Query(ctx, `SELECT id::text,product_name,COALESCE(variant_title,''),sku,unit_price_rial,quantity,line_total_rial FROM order_items WHERE order_id=$1 ORDER BY id`, id)
	if err != nil {
		return page, err
	}
	defer rows.Close()
	page.Items = []OrderItem{}
	for rows.Next() {
		var item OrderItem
		if err = rows.Scan(&item.ID, &item.ProductName, &item.VariantTitle, &item.SKU, &item.UnitPriceRial, &item.Quantity, &item.LineTotalRial); err != nil {
			return page, err
		}
		page.Items = append(page.Items, item)
	}
	return page, rows.Err()
}

// StartManualPayment serializes attempts and reuses the current pending payment.
func (s *Service) StartManualPayment(ctx context.Context, id, key string) (Order, error) {
	if key == "" || len(key) > 128 {
		return Order{}, ErrConflict
	}
	resolved, resolveErr := s.resolvePayment(ctx)
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return Order{}, err
	}
	defer tx.Rollback(ctx)
	var order Order
	var valid bool
	err = tx.QueryRow(ctx, `SELECT o.id::text,o.number,o.status::text,o.total_rial,
    m.expires_at>now() AND EXISTS(SELECT 1 FROM order_items i WHERE i.order_id=o.id)
    AND NOT EXISTS(SELECT 1 FROM order_items i LEFT JOIN inventory_reservations r ON r.order_item_id=i.id WHERE i.order_id=o.id AND (r.id IS NULL OR r.status<>'active' OR r.expires_at<=now()))
    FROM orders o JOIN manual_orders m ON m.order_id=o.id WHERE o.id::text=$1 FOR NO KEY UPDATE OF o`, id).Scan(&order.ID, &order.Number, &order.Status, &order.TotalRial, &valid)
	if errors.Is(err, pgx.ErrNoRows) {
		return order, ErrNotFound
	}
	if err != nil {
		return order, err
	}
	if order.Status != "pending_payment" || !valid {
		return order, ErrConflict
	}
	order.PaymentURL, err = s.openPayment(ctx, tx, order, "manual-payment:"+id+":"+key, resolved, resolveErr)
	if err != nil {
		return order, err
	}
	if err = tx.Commit(ctx); err != nil {
		return order, err
	}
	return order, nil
}
