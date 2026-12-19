package operations

import (
	"commerce-platform/backend/internal/stocktrace"
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	"commerce-platform/backend/internal/changehistory"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrNotFound = errors.New("not found")
var ErrConflict = errors.New("conflict")
var ErrInvalidTransition = errors.New("invalid transition")

type Service struct{ DB *pgxpool.Pool }

type OrderFilter struct {
	Query, Status, PaymentStatus string
	Limit, Offset                int
}
type OrderSummary struct {
	ShippingPayOnDelivery bool      `json:"shipping_pay_on_delivery"`
	ID                    string    `json:"id"`
	Number                int64     `json:"number"`
	Status                string    `json:"status"`
	PaymentStatus         string    `json:"payment_status"`
	TotalRial             int64     `json:"total_rial"`
	ShippingMethod        string    `json:"shipping_method"`
	TrackingCode          string    `json:"tracking_code"`
	CustomerPhone         string    `json:"customer_phone"`
	CustomerName          string    `json:"customer_name"`
	CreatedAt             time.Time `json:"created_at"`
}
type Page[T any] struct {
	Items  []T   `json:"items"`
	Total  int64 `json:"total"`
	Limit  int   `json:"limit"`
	Offset int   `json:"offset"`
}
type Address struct {
	RecipientName string `json:"recipient_name"`
	Phone         string `json:"phone"`
	Province      string `json:"province"`
	City          string `json:"city"`
	Address       string `json:"address"`
	PostalCode    string `json:"postal_code"`
}
type OrderItem struct {
	ID            string `json:"id"`
	VariantID     string `json:"variant_id"`
	ProductName   string `json:"product_name"`
	VariantTitle  string `json:"variant_title"`
	SKU           string `json:"sku"`
	UnitPriceRial int64  `json:"unit_price_rial"`
	LineTotalRial int64  `json:"line_total_rial"`
	Quantity      int    `json:"quantity"`
}
type Payment struct {
	ID              string         `json:"id"`
	Provider        string         `json:"provider"`
	Authority       string         `json:"authority"`
	ReferenceNumber string         `json:"reference_number"`
	Status          string         `json:"status"`
	AmountRial      int64          `json:"amount_rial"`
	VerifiedAt      *time.Time     `json:"verified_at"`
	CreatedAt       time.Time      `json:"created_at"`
	Events          []PaymentEvent `json:"events"`
}
type PaymentEvent struct {
	Type      string          `json:"type"`
	Payload   json.RawMessage `json:"payload"`
	CreatedAt time.Time       `json:"created_at"`
}
type Shipment struct {
	ID           string     `json:"id"`
	Carrier      string     `json:"carrier"`
	TrackingCode string     `json:"tracking_code"`
	Status       string     `json:"status"`
	ShippedAt    *time.Time `json:"shipped_at"`
	DeliveredAt  *time.Time `json:"delivered_at"`
	CreatedAt    time.Time  `json:"created_at"`
}
type StatusHistory struct {
	FromStatus string    `json:"from_status"`
	ToStatus   string    `json:"to_status"`
	Reason     string    `json:"reason"`
	Actor      string    `json:"actor"`
	CreatedAt  time.Time `json:"created_at"`
}
type Refund struct {
	ID                string    `json:"id"`
	PaymentID         string    `json:"payment_id"`
	Status            string    `json:"status"`
	ProviderReference string    `json:"provider_reference"`
	AmountRial        int64     `json:"amount_rial"`
	CreatedAt         time.Time `json:"created_at"`
}
type OrderDetail struct {
	RequiresShipping bool  `json:"requires_shipping"`
	HasFulfillments  bool  `json:"has_fulfillments"`
	IsManual         bool  `json:"is_manual"`
	WalletRial       int64 `json:"wallet_rial"`
	OrderSummary
	AllowedShipmentStatuses []string        `json:"allowed_shipment_statuses"`
	SubtotalRial            int64           `json:"subtotal_rial"`
	ShippingRial            int64           `json:"shipping_rial"`
	DiscountRial            int64           `json:"discount_rial"`
	CustomerNote            string          `json:"customer_note"`
	Address                 Address         `json:"address"`
	Items                   []OrderItem     `json:"items"`
	Payments                []Payment       `json:"payments"`
	Shipments               []Shipment      `json:"shipments"`
	History                 []StatusHistory `json:"history"`
	Refunds                 []Refund        `json:"refunds"`
}
type InventoryFilter struct {
	Query                string
	LowStock, OutOfStock bool
	Limit, Offset        int
}
type InventoryItem struct {
	TrackingMode string    `json:"tracking_mode"`
	Weighted     bool      `json:"weighted"`
	VariantID    string    `json:"variant_id"`
	ProductID    string    `json:"product_id"`
	ProductName  string    `json:"product_name"`
	VariantTitle string    `json:"variant_title"`
	SKU          string    `json:"sku"`
	OnHand       int       `json:"on_hand"`
	Reserved     int       `json:"reserved"`
	Available    int       `json:"available"`
	UpdatedAt    time.Time `json:"updated_at"`
}
type InventoryMovement struct {
	ID        int64     `json:"id"`
	Delta     int       `json:"delta"`
	Reason    string    `json:"reason"`
	CreatedAt time.Time `json:"created_at"`
}

func (s *Service) Orders(ctx context.Context, filter OrderFilter) (Page[OrderSummary], error) {
	page := Page[OrderSummary]{Items: []OrderSummary{}, Limit: filter.Limit, Offset: filter.Offset}
	where := `WHERE ($1='' OR o.status::text=$1) AND ($2='' OR COALESCE(pay.status::text,'')=$2) AND ($3='' OR u.phone ILIKE '%'||$3||'%' OR COALESCE(u.first_name,'') ILIKE '%'||$3||'%' OR COALESCE(u.last_name,'') ILIKE '%'||$3||'%' OR o.number::text=$3)`
	if err := s.DB.QueryRow(ctx, `SELECT count(*) FROM orders o JOIN users u ON u.id=o.user_id LEFT JOIN LATERAL(SELECT status FROM payments WHERE order_id=o.id ORDER BY created_at DESC LIMIT 1)pay ON true `+where, filter.Status, filter.PaymentStatus, strings.TrimSpace(filter.Query)).Scan(&page.Total); err != nil {
		return page, err
	}
	rows, err := s.DB.Query(ctx, `SELECT o.id::text,o.number,o.status::text,COALESCE(pay.status::text,''),o.total_rial,COALESCE(sm.name,''),o.shipping_pay_on_delivery,COALESCE(sh.tracking_code,''),COALESCE(u.phone,''),trim(COALESCE(u.first_name,'')||' '||COALESCE(u.last_name,'')),o.created_at FROM orders o JOIN users u ON u.id=o.user_id LEFT JOIN shipping_methods sm ON sm.id=o.shipping_method_id LEFT JOIN LATERAL(SELECT status FROM payments WHERE order_id=o.id ORDER BY created_at DESC LIMIT 1)pay ON true LEFT JOIN LATERAL(SELECT tracking_code FROM shipments WHERE order_id=o.id ORDER BY created_at DESC LIMIT 1)sh ON true `+where+` ORDER BY o.created_at DESC,o.id LIMIT $4 OFFSET $5`, filter.Status, filter.PaymentStatus, strings.TrimSpace(filter.Query), filter.Limit, filter.Offset)
	if err != nil {
		return page, err
	}
	defer rows.Close()
	for rows.Next() {
		var item OrderSummary
		if err = rows.Scan(&item.ID, &item.Number, &item.Status, &item.PaymentStatus, &item.TotalRial, &item.ShippingMethod, &item.ShippingPayOnDelivery, &item.TrackingCode, &item.CustomerPhone, &item.CustomerName, &item.CreatedAt); err != nil {
			return page, err
		}
		page.Items = append(page.Items, item)
	}
	return page, rows.Err()
}

func (s *Service) Order(ctx context.Context, id string) (OrderDetail, error) {
	var out OrderDetail
	var snapshot []byte
	err := s.DB.QueryRow(ctx, `SELECT o.id::text,o.number,o.status::text,COALESCE(pay.status::text,''),o.total_rial,COALESCE(sm.name,''),o.shipping_pay_on_delivery,COALESCE(sh.tracking_code,''),COALESCE(u.phone,''),trim(COALESCE(u.first_name,'')||' '||COALESCE(u.last_name,'')),o.created_at,o.subtotal_rial,o.shipping_rial,o.discount_rial,o.wallet_rial,COALESCE(o.customer_note,''),o.address_snapshot,EXISTS(SELECT 1 FROM manual_orders m WHERE m.order_id=o.id),o.shipping_method_id IS NOT NULL,EXISTS(SELECT 1 FROM order_items oi JOIN order_item_fulfillments f ON f.order_item_id=oi.id WHERE oi.order_id=o.id) FROM orders o JOIN users u ON u.id=o.user_id LEFT JOIN shipping_methods sm ON sm.id=o.shipping_method_id LEFT JOIN LATERAL(SELECT status FROM payments WHERE order_id=o.id ORDER BY created_at DESC LIMIT 1)pay ON true LEFT JOIN LATERAL(SELECT tracking_code FROM shipments WHERE order_id=o.id ORDER BY created_at DESC LIMIT 1)sh ON true WHERE o.id=$1`, id).Scan(&out.ID, &out.Number, &out.Status, &out.PaymentStatus, &out.TotalRial, &out.ShippingMethod, &out.ShippingPayOnDelivery, &out.TrackingCode, &out.CustomerPhone, &out.CustomerName, &out.CreatedAt, &out.SubtotalRial, &out.ShippingRial, &out.DiscountRial, &out.WalletRial, &out.CustomerNote, &snapshot, &out.IsManual, &out.RequiresShipping, &out.HasFulfillments)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, ErrNotFound
	}
	if err != nil {
		return out, err
	}
	var address struct {
		RecipientName string `json:"recipient_name"`
		Phone         string `json:"phone"`
		Province      string `json:"province"`
		City          string `json:"city"`
		Address       string `json:"address"`
		PostalCode    string `json:"postal_code"`
	}
	if err = json.Unmarshal(snapshot, &address); err != nil {
		return out, err
	}
	out.Address = Address(address)
	rows, err := s.DB.Query(ctx, `SELECT id::text,COALESCE(variant_id::text,''),product_name,COALESCE(variant_title,''),sku,unit_price_rial,quantity,line_total_rial FROM order_items WHERE order_id=$1 ORDER BY id`, id)
	if err != nil {
		return out, err
	}
	out.Items = []OrderItem{}
	for rows.Next() {
		var item OrderItem
		if err = rows.Scan(&item.ID, &item.VariantID, &item.ProductName, &item.VariantTitle, &item.SKU, &item.UnitPriceRial, &item.Quantity, &item.LineTotalRial); err != nil {
			rows.Close()
			return out, err
		}
		out.Items = append(out.Items, item)
	}
	rows.Close()
	rows, err = s.DB.Query(ctx, `SELECT p.id::text,pp.code,COALESCE(p.authority,''),COALESCE(p.reference_number,''),p.status::text,p.amount_rial,p.verified_at,p.created_at FROM payments p JOIN payment_providers pp ON pp.id=p.provider_id WHERE p.order_id=$1 ORDER BY p.created_at DESC`, id)
	if err != nil {
		return out, err
	}
	out.Payments = []Payment{}
	for rows.Next() {
		var item Payment
		if err = rows.Scan(&item.ID, &item.Provider, &item.Authority, &item.ReferenceNumber, &item.Status, &item.AmountRial, &item.VerifiedAt, &item.CreatedAt); err != nil {
			rows.Close()
			return out, err
		}
		events, e := s.paymentEvents(ctx, item.ID)
		if e != nil {
			rows.Close()
			return out, e
		}
		item.Events = events
		out.Payments = append(out.Payments, item)
	}
	rows.Close()
	rows, err = s.DB.Query(ctx, `SELECT id::text,COALESCE(carrier,''),COALESCE(tracking_code,''),status,shipped_at,delivered_at,created_at FROM shipments WHERE order_id=$1 ORDER BY created_at DESC`, id)
	if err != nil {
		return out, err
	}
	out.Shipments = []Shipment{}
	for rows.Next() {
		var item Shipment
		if err = rows.Scan(&item.ID, &item.Carrier, &item.TrackingCode, &item.Status, &item.ShippedAt, &item.DeliveredAt, &item.CreatedAt); err != nil {
			rows.Close()
			return out, err
		}
		out.Shipments = append(out.Shipments, item)
	}
	rows.Close()
	rows, err = s.DB.Query(ctx, `SELECT COALESCE(h.from_status::text,''),h.to_status::text,COALESCE(h.reason,''),COALESCE(trim(u.first_name||' '||u.last_name),u.phone,''),h.created_at FROM order_status_history h LEFT JOIN users u ON u.id=h.actor_id WHERE h.order_id=$1 ORDER BY h.created_at DESC,h.id DESC`, id)
	if err != nil {
		return out, err
	}
	out.History = []StatusHistory{}
	for rows.Next() {
		var item StatusHistory
		if err = rows.Scan(&item.FromStatus, &item.ToStatus, &item.Reason, &item.Actor, &item.CreatedAt); err != nil {
			rows.Close()
			return out, err
		}
		out.History = append(out.History, item)
	}
	rows.Close()
	rows, err = s.DB.Query(ctx, `SELECT r.id::text,r.payment_id::text,r.status,r.amount_rial,COALESCE(r.provider_reference,''),r.created_at FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.order_id=$1 ORDER BY r.created_at DESC`, id)
	if err != nil {
		return out, err
	}
	out.Refunds = []Refund{}
	for rows.Next() {
		var item Refund
		if err = rows.Scan(&item.ID, &item.PaymentID, &item.Status, &item.AmountRial, &item.ProviderReference, &item.CreatedAt); err != nil {
			rows.Close()
			return out, err
		}
		out.Refunds = append(out.Refunds, item)
	}
	rows.Close()
	out.AllowedShipmentStatuses = append([]string{}, shipmentOptions[out.Status]...)
	if !out.RequiresShipping {
		out.AllowedShipmentStatuses = []string{}
	}
	return out, nil
}

func (s *Service) paymentEvents(ctx context.Context, paymentID string) ([]PaymentEvent, error) {
	rows, err := s.DB.Query(ctx, `SELECT event_type,payload,created_at FROM payment_events WHERE payment_id=$1 ORDER BY created_at DESC,id DESC`, paymentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []PaymentEvent{}
	for rows.Next() {
		var item PaymentEvent
		if err = rows.Scan(&item.Type, &item.Payload, &item.CreatedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

var transitions = map[string]map[string]bool{"pending_payment": {"cancelled": true}, "paid": {"processing": true}}

func (s *Service) UpdateOrderStatus(ctx context.Context, id, actor, target, reason string) error {
	tx, err := s.DB.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.Serializable})
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var current string
	if err = tx.QueryRow(ctx, `SELECT status::text FROM orders WHERE id=$1 FOR UPDATE`, id).Scan(&current); errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	if current == target {
		return nil
	}
	if !transitions[current][target] {
		return ErrInvalidTransition
	}
	if current == "pending_payment" && target == "cancelled" {
		var verifying bool
		if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM payments WHERE order_id=$1 AND status='pending')`, id).Scan(&verifying); err != nil {
			return err
		}
		if verifying {
			return ErrInvalidTransition
		}
		_, err = tx.Exec(ctx, `UPDATE inventory i SET reserved=GREATEST(0,i.reserved-r.quantity),updated_at=now() FROM inventory_reservations r JOIN order_items oi ON oi.id=r.order_item_id WHERE oi.order_id=$1 AND r.variant_id=i.variant_id AND r.status='active'`, id)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE inventory_reservations SET status='released',updated_at=now() WHERE status='active' AND order_item_id IN(SELECT id FROM order_items WHERE order_id=$1)`, id)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE payments SET status='cancelled',updated_at=now() WHERE order_id=$1 AND status IN('initiated','pending')`, id)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `INSERT INTO payment_events(payment_id,event_type,payload)SELECT id,'cancelled','{"reason":"operator_cancelled"}'::jsonb FROM payments WHERE order_id=$1 AND status='cancelled' AND NOT EXISTS(SELECT 1 FROM payment_events e WHERE e.payment_id=payments.id AND e.event_type='cancelled')`, id)
		if err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, `DELETE FROM promotion_redemptions WHERE order_id=$1`, id); err != nil {
			return err
		}
	}
	if _, err = tx.Exec(ctx, `UPDATE orders SET status=$2,updated_at=now() WHERE id=$1`, id, target); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO order_status_history(order_id,from_status,to_status,actor_id,reason)VALUES($1,$2,$3,$4,NULLIF($5,''))`, id, current, target, actor, strings.TrimSpace(reason)); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

var shipmentOptions = map[string][]string{
	"paid":       {"pending", "ready", "cancelled"},
	"processing": {"pending", "ready", "shipped", "cancelled"},
	"shipped":    {"shipped", "delivered", "cancelled"},
	"delivered":  {"delivered", "returned"},
}

func (s *Service) UpdateShipment(ctx context.Context, orderID, actor, carrier, tracking, status string, selections ...stocktrace.Selection) error {
	valid := map[string]bool{"pending": true, "ready": true, "shipped": true, "delivered": true, "returned": true, "cancelled": true}
	if !valid[status] {
		return ErrConflict
	}
	if (status == "shipped" || status == "delivered") && strings.TrimSpace(tracking) == "" {
		return ErrConflict
	}
	tx, err := s.DB.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.Serializable})
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err := changehistory.SetActor(ctx, tx); err != nil {
		return err
	}
	var orderStatus string
	var requiresShipping bool
	if err = tx.QueryRow(ctx, `SELECT status::text,shipping_method_id IS NOT NULL FROM orders WHERE id=$1 FOR UPDATE`, orderID).Scan(&orderStatus, &requiresShipping); errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	if !requiresShipping || !slices.Contains(shipmentOptions[orderStatus], status) {
		return ErrInvalidTransition
	}
	if status == "shipped" && orderStatus != "shipped" {
		var checked stocktrace.Selection
		if len(selections) > 0 {
			checked = selections[0]
		}
		if err = stocktrace.Confirm(ctx, tx, orderID, checked); err != nil {
			return err
		}
	}
	var shipmentID string
	err = tx.QueryRow(ctx, `SELECT id::text FROM shipments WHERE order_id=$1 ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, orderID).Scan(&shipmentID)
	if errors.Is(err, pgx.ErrNoRows) {
		if err = tx.QueryRow(ctx, `INSERT INTO shipments(order_id,carrier,tracking_code,status,shipped_at,delivered_at)VALUES($1,NULLIF($2,''),NULLIF($3,''),$4,CASE WHEN $4 IN('shipped','delivered') THEN now() END,CASE WHEN $4='delivered' THEN now() END)RETURNING id::text`, orderID, strings.TrimSpace(carrier), strings.TrimSpace(tracking), status).Scan(&shipmentID); err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, `INSERT INTO shipment_items(shipment_id,order_item_id,quantity)SELECT $1,id,quantity FROM order_items WHERE order_id=$2`, shipmentID, orderID); err != nil {
			return err
		}
	} else if err != nil {
		return err
	} else {
		_, err = tx.Exec(ctx, `UPDATE shipments SET carrier=NULLIF($2,''),tracking_code=NULLIF($3,''),status=$4,shipped_at=CASE WHEN $4 IN('shipped','delivered') THEN COALESCE(shipped_at,now()) ELSE shipped_at END,delivered_at=CASE WHEN $4='delivered' THEN COALESCE(delivered_at,now()) ELSE delivered_at END WHERE id=$1`, shipmentID, strings.TrimSpace(carrier), strings.TrimSpace(tracking), status)
		if err != nil {
			return err
		}
	}
	target := ""
	if status == "ready" && orderStatus == "paid" {
		target = "processing"
	}
	if status == "shipped" && orderStatus == "processing" {
		target = "shipped"
	}
	if status == "delivered" && orderStatus == "shipped" {
		var pendingService bool
		if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM order_items oi JOIN order_item_fulfillments f ON f.order_item_id=oi.id WHERE oi.order_id=$1 AND f.kind='service' AND f.status<>'completed')`, orderID).Scan(&pendingService); err != nil {
			return err
		}
		if !pendingService {
			target = "delivered"
		}
	}
	if target != "" {
		if _, err = tx.Exec(ctx, `UPDATE orders SET status=$2,updated_at=now() WHERE id=$1`, orderID, target); err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, `INSERT INTO order_status_history(order_id,from_status,to_status,actor_id,reason)VALUES($1,$2,$3,$4,'shipment_status')`, orderID, orderStatus, target, actor); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (s *Service) Inventory(ctx context.Context, filter InventoryFilter) (Page[InventoryItem], error) {
	page := Page[InventoryItem]{Items: []InventoryItem{}, Limit: filter.Limit, Offset: filter.Offset}
	where := `LEFT JOIN brands b ON b.id=p.brand_id
		CROSS JOIN LATERAL (SELECT lower(translate($1, 'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', 'یک01234567890123456789')) AS term) q
		WHERE (q.term='' OR strpos(lower(translate(concat_ws(' ',p.name,b.name,v.title),
			'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', 'یک01234567890123456789')),q.term)>0
			OR EXISTS (SELECT 1 FROM unnest(ARRAY[v.sku,v.barcode,p.model]) AS value
				WHERE strpos(lower(translate(value,'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩','یک01234567890123456789')),q.term)>0
				OR (regexp_replace(q.term,'[[:space:]‌-]','','g')<>'' AND
					strpos(regexp_replace(lower(translate(value,'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩','یک01234567890123456789')),'[[:space:]‌-]','','g'),
						regexp_replace(q.term,'[[:space:]‌-]','','g'))>0)))
		AND (NOT $2 OR i.on_hand-i.reserved<=3)
		AND (NOT $3 OR i.on_hand-i.reserved<=0)`
	if strings.TrimSpace(filter.Query) != "" {
		// LIKE uses the trigram index. Escape user input to preserve literal
		// substring matching for percent signs, underscores and backslashes.
		where = `JOIN inventory_search search ON search.variant_id=v.id ` + where
		where += ` AND (
            search.document LIKE '%' || replace(replace(replace(q.term, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%'
            OR (regexp_replace(q.term,'[[:space:]‌-]','','g')<>'' AND
                search.document LIKE '%' || replace(replace(replace(regexp_replace(q.term,'[[:space:]‌-]','','g'), E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%')
        )`
	}

	if strings.TrimSpace(filter.Query) == "" {
		// No catalog text is needed for an unfiltered inventory count.
		if err := s.DB.QueryRow(ctx, `SELECT count(*) FROM inventory
            WHERE (NOT $1 OR on_hand-reserved<=3) AND (NOT $2 OR on_hand-reserved<=0)`,
			filter.LowStock, filter.OutOfStock).Scan(&page.Total); err != nil {
			return page, err
		}
	} else if err := s.DB.QueryRow(ctx, `SELECT count(*) FROM inventory i JOIN product_variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id `+where, strings.TrimSpace(filter.Query), filter.LowStock, filter.OutOfStock).Scan(&page.Total); err != nil {
		return page, err
	}
	rows, err := s.DB.Query(ctx, `SELECT v.id::text,p.id::text,p.name,v.title,v.sku,v.tracking_mode,v.sale_step_grams IS NOT NULL,i.on_hand,i.reserved,i.on_hand-i.reserved,i.updated_at FROM inventory i JOIN product_variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id `+where+` ORDER BY (v.sku=$1) DESC,(i.on_hand-i.reserved),p.name,v.sku LIMIT $4 OFFSET $5`, strings.TrimSpace(filter.Query), filter.LowStock, filter.OutOfStock, filter.Limit, filter.Offset)
	if err != nil {
		return page, err
	}
	defer rows.Close()
	for rows.Next() {
		var item InventoryItem
		if err = rows.Scan(&item.VariantID, &item.ProductID, &item.ProductName, &item.VariantTitle, &item.SKU, &item.TrackingMode, &item.Weighted, &item.OnHand, &item.Reserved, &item.Available, &item.UpdatedAt); err != nil {
			return page, err
		}
		page.Items = append(page.Items, item)
	}
	return page, rows.Err()
}

func (s *Service) AdjustInventory(ctx context.Context, variantID string, delta int, reason string) (InventoryItem, error) {
	return s.AdjustInventoryChecked(ctx, variantID, delta, reason, nil)
}

func (s *Service) AdjustInventoryChecked(ctx context.Context, variantID string, delta int, reason string, previous *int) (InventoryItem, error) {
	var out InventoryItem
	if delta == 0 || strings.TrimSpace(reason) == "" {
		return out, ErrConflict
	}
	tx, err := s.DB.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.Serializable})
	if err != nil {
		return out, err
	}
	defer tx.Rollback(ctx)
	if err := changehistory.SetActor(ctx, tx); err != nil {
		return InventoryItem{}, err
	}
	if err = stocktrace.RequireManualStock(ctx, tx, variantID); errors.Is(err, pgx.ErrNoRows) {
		return out, ErrNotFound
	} else if err != nil {
		return out, err
	}
	var current, reserved int
	if err = tx.QueryRow(ctx, `SELECT on_hand,reserved FROM inventory WHERE variant_id=$1 FOR UPDATE`, variantID).Scan(&current, &reserved); errors.Is(err, pgx.ErrNoRows) {
		return out, ErrNotFound
	}
	if err != nil {
		return out, err
	}
	if previous != nil && *previous != current {
		return out, stocktrace.ErrStockChanged
	}
	next := current + delta
	if next < reserved || next < 0 || next > 2147483647 {
		return out, ErrConflict
	}
	if _, err = tx.Exec(ctx, `UPDATE inventory SET on_hand=$2,updated_at=now() WHERE variant_id=$1`, variantID, next); err != nil {
		return out, err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO inventory_movements(variant_id,delta,reason)VALUES($1,$2,$3)`, variantID, delta, "admin:"+strings.TrimSpace(reason)); err != nil {
		return out, err
	}
	if err = tx.Commit(ctx); err != nil {
		return out, err
	}
	err = s.DB.QueryRow(ctx, `SELECT v.id::text,p.id::text,p.name,v.title,v.sku,v.tracking_mode,v.sale_step_grams IS NOT NULL,i.on_hand,i.reserved,i.on_hand-i.reserved,i.updated_at FROM inventory i JOIN product_variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id WHERE v.id=$1`, variantID).Scan(&out.VariantID, &out.ProductID, &out.ProductName, &out.VariantTitle, &out.SKU, &out.TrackingMode, &out.Weighted, &out.OnHand, &out.Reserved, &out.Available, &out.UpdatedAt)
	return out, err
}

func (s *Service) InventoryMovements(ctx context.Context, variantID string, limit int) ([]InventoryMovement, error) {
	rows, err := s.DB.Query(ctx, `SELECT id,delta,reason,created_at FROM inventory_movements WHERE variant_id=$1 ORDER BY created_at DESC,id DESC LIMIT $2`, variantID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []InventoryMovement{}
	for rows.Next() {
		var item InventoryMovement
		if err = rows.Scan(&item.ID, &item.Delta, &item.Reason, &item.CreatedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}
