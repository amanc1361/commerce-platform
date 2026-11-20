package torob

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
)

type TrackedOrderProduct struct {
	ProductURL   string `json:"product_url"`
	ProductPrice int64  `json:"product_price"`
	Quantity     int    `json:"quantity"`
}

type TrackedOrder struct {
	PurchaseTimestamp    time.Time             `json:"purchase_timestamp"`
	LastUpdatedTimestamp time.Time             `json:"last_updated_timestamp"`
	TorobClickID         string                `json:"torob_clid"`
	Status               string                `json:"status"`
	PSP                  string                `json:"psp,omitempty"`
	OrderValue           int64                 `json:"order_value,omitempty"`
	ShippingAmount       int64                 `json:"shipping_amount,omitempty"`
	PhoneNumber          string                `json:"phone_number,omitempty"`
	Products             []TrackedOrderProduct `json:"products,omitempty"`
}

func (s *Service) Orders(ctx context.Context, purchasedAfter time.Time, limit int) ([]TrackedOrder, error) {
	settings, err := s.Settings(ctx)
	if err != nil {
		return nil, err
	}
	if !settings.Enabled || !settings.OrderTrackingEnabled {
		return nil, ErrDisabled
	}
	if limit < 1 || limit > 1000 {
		return nil, errors.New("limit must be between 1 and 1000")
	}
	rows, err := s.DB.Query(ctx, `SELECT o.id::text,o.created_at,o.updated_at,o.torob_clid,o.status::text,
		COALESCE((SELECT pp.code FROM payments pay JOIN payment_providers pp ON pp.id=pay.provider_id WHERE pay.order_id=o.id AND pay.status='succeeded' ORDER BY pay.created_at DESC LIMIT 1),''),
		GREATEST(o.subtotal_rial-COALESCE((SELECT sum(od.amount_rial) FROM order_discounts od JOIN promotions promo ON promo.id=od.promotion_id WHERE od.order_id=o.id AND promo.kind<>'free_shipping'),0),0),
		GREATEST(o.shipping_rial-COALESCE((SELECT sum(od.amount_rial) FROM order_discounts od JOIN promotions promo ON promo.id=od.promotion_id WHERE od.order_id=o.id AND promo.kind='free_shipping'),0),0),
		COALESCE(o.address_snapshot->>'phone','')
		FROM orders o
		WHERE o.torob_clid IS NOT NULL AND o.created_at>$1
		  AND o.status IN ('paid','processing','shipped','delivered','cancelled','refunded','partially_refunded')
		ORDER BY o.created_at ASC,o.id ASC LIMIT $2`, purchasedAfter.UTC(), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := make([]TrackedOrder, 0)
	for rows.Next() {
		var orderID, sourceStatus string
		var order TrackedOrder
		var subtotalRial, shippingRial int64
		if err := rows.Scan(&orderID, &order.PurchaseTimestamp, &order.LastUpdatedTimestamp, &order.TorobClickID, &sourceStatus, &order.PSP, &subtotalRial, &shippingRial, &order.PhoneNumber); err != nil {
			return nil, err
		}
		order.Status = "completed"
		if sourceStatus == "cancelled" || sourceStatus == "refunded" || sourceStatus == "partially_refunded" {
			order.Status = "cancelled"
		}
		order.PurchaseTimestamp = order.PurchaseTimestamp.UTC()
		order.LastUpdatedTimestamp = order.LastUpdatedTimestamp.UTC()
		order.OrderValue = toman(subtotalRial)
		order.ShippingAmount = toman(shippingRial)
		productRows, queryErr := s.DB.Query(ctx, `SELECT p.slug,oi.variant_id::text,oi.unit_price_rial,oi.quantity
			FROM order_items oi JOIN product_variants v ON v.id=oi.variant_id JOIN products p ON p.id=v.product_id
			WHERE oi.order_id=$1 ORDER BY oi.id`, orderID)
		if queryErr != nil {
			return nil, queryErr
		}
		for productRows.Next() {
			var slug, variantID string
			var unitRial int64
			var quantity int
			if scanErr := productRows.Scan(&slug, &variantID, &unitRial, &quantity); scanErr != nil {
				productRows.Close()
				return nil, scanErr
			}
			order.Products = append(order.Products, TrackedOrderProduct{ProductURL: settings.ProductURL(slug, variantID), ProductPrice: toman(unitRial), Quantity: quantity})
		}
		if err := productRows.Err(); err != nil {
			productRows.Close()
			return nil, err
		}
		productRows.Close()
		result = append(result, order)
	}
	return result, rows.Err()
}

func ValidateClickID(value string) (string, error) {
	value = strings.TrimSpace(value)
	if len(value) < 1 || len(value) > 200 {
		return "", fmt.Errorf("invalid torob_clid length")
	}
	for _, r := range value {
		if r <= 0x20 || r == 0x7f {
			return "", errors.New("invalid torob_clid")
		}
	}
	return value, nil
}
