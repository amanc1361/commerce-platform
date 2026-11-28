package integrations

import (
	"context"
	"errors"
	"commerce-platform/backend/internal/auth"
	"github.com/jackc/pgx/v5"
	"strconv"
)

// Claim one delivery at a time. A failed or interrupted send becomes eligible again after the lease.
func (s *Service) NotifyAvailableStock(ctx context.Context) error {
	_, err := s.DB.Exec(ctx, `UPDATE stock_watches w SET ready_at=now() FROM storefront_stock v WHERE w.variant_id=v.variant_id AND w.ready_at IS NULL AND v.purchasable`)
	if err != nil {
		return err
	}
	settings, err := s.Get(ctx, "sms")
	if err != nil {
		return err
	}
	if !settings.Enabled {
		return nil
	}
	template := settings.Config["stock_template_"+settings.Provider]
	if template == "" {
		return nil
	}
	secret, err := s.secret(ctx, "sms")
	if err != nil {
		return err
	}
	var sender auth.Sender
	switch settings.Provider {
	case "kavenegar":
		sender = auth.KavenegarSender{APIKey: secret, Template: template}
	case "smsir":
		id, e := strconv.ParseInt(template, 10, 64)
		if e != nil {
			return e
		}
		sender = auth.SMSIRSender{APIKey: secret, TemplateID: id, Parameter: "SKU"}
	default:
		return nil
	}
	for n := 0; n < 25; n++ {
		var user, variant, phone, sku string
		err = s.DB.QueryRow(ctx, `WITH candidate AS (
   SELECT w.user_id,w.variant_id,u.phone,s.sku FROM stock_watches w JOIN storefront_stock s USING(variant_id)
   JOIN users u ON u.id=w.user_id WHERE w.sms_sent_at IS NULL AND w.ready_at IS NOT NULL AND w.next_attempt<=now()
   AND u.is_active AND u.phone IS NOT NULL AND s.purchasable ORDER BY w.next_attempt FOR UPDATE OF w SKIP LOCKED LIMIT 1)
   UPDATE stock_watches w SET next_attempt=now()+interval '15 minutes' FROM candidate c
   WHERE w.user_id=c.user_id AND w.variant_id=c.variant_id RETURNING c.user_id::text,c.variant_id::text,c.phone,c.sku`).Scan(&user, &variant, &phone, &sku)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if err = sender.SendOTP(ctx, phone, sku); err != nil {
			return err
		}
		if _, err = s.DB.Exec(ctx, `UPDATE stock_watches SET sms_sent_at=now() WHERE user_id=$1 AND variant_id=$2 AND ready_at IS NOT NULL`, user, variant); err != nil {
			return err
		}
	}
	return nil
}
