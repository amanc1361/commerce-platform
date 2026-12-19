package commerce

import (
	"context"
	"errors"
	"fmt"

	"commerce-platform/backend/internal/payment"
	"github.com/jackc/pgx/v5"
)

var ErrVerificationPending = errors.New("payment verification pending")

// Lock the order first in every payment transition, including expiry and retry.
func (s *Service) CompletePayment(ctx context.Context, authority string, success bool) (Order, error) {
	var o Order
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return o, err
	}
	defer tx.Rollback(ctx)
	var id string
	err = tx.QueryRow(ctx, `SELECT p.id::text,o.id::text,o.number,o.status,o.subtotal_rial,o.shipping_rial,o.discount_rial,o.total_rial,o.wallet_rial,COALESCE(sm.code,''),o.shipping_pay_on_delivery,o.created_at
		FROM payments p JOIN orders o ON o.id=p.order_id LEFT JOIN shipping_methods sm ON sm.id=o.shipping_method_id WHERE p.authority=$1 FOR UPDATE OF o`, authority).Scan(&id, &o.ID, &o.Number, &o.Status, &o.SubtotalRial, &o.ShippingRial, &o.DiscountRial, &o.TotalRial, &o.WalletRial, &o.ShippingMethod, &o.ShippingPayOnDelivery, &o.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return o, ErrNotFound
	}
	if err != nil {
		return o, err
	}
	var status, provider string
	if err = tx.QueryRow(ctx, `SELECT p.status,pp.code FROM payments p JOIN payment_providers pp ON pp.id=p.provider_id WHERE p.id=$1`, id).Scan(&status, &provider); err != nil {
		return o, err
	}
	if o.Status != "pending_payment" || status == "failed" || status == "cancelled" {
		return o, nil
	}
	if status == "pending" {
		return o, ErrVerificationPending
	}
	if status != "initiated" {
		return o, ErrConflict
	}

	// A browser callback is only a notification. Verify real gateway attempts server-side.
	if !success && provider == "mock" {
		o.Status, err = failPaymentAttempt(ctx, tx, o.ID, id)
		if err != nil {
			return o, err
		}
		return o, tx.Commit(ctx)
	}
	if _, err = tx.Exec(ctx, `UPDATE payments SET status='pending',updated_at=now() WHERE id=$1`, id); err != nil {
		return o, err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO outbox_events(topic,aggregate_id,payload,available_at) VALUES('payment.verify',$1,'{}',now()+interval '30 seconds')`, id); err != nil {
		return o, err
	}
	if err = tx.Commit(ctx); err != nil {
		return o, err
	}
	o.Status, err = s.VerifyPendingPayment(ctx, id)
	if err != nil {
		o.Status = "pending_payment"
		return o, fmt.Errorf("%w: %w", ErrVerificationPending, err)
	}
	return o, nil
}

func failPaymentAttempt(ctx context.Context, tx pgx.Tx, orderID, id string) (string, error) {
	if _, err := tx.Exec(ctx, `UPDATE payments SET status='failed',updated_at=now() WHERE id=$1`, id); err != nil {
		return "", err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO payment_events(payment_id,event_type,payload) VALUES($1,'failed','{"reason":"payment_failed"}')`, id); err != nil {
		return "", err
	}
	var other bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM payments WHERE order_id=$1 AND status IN ('initiated','pending'))`, orderID).Scan(&other); err != nil {
		return "", err
	}
	if other {
		return "pending_payment", nil
	}
	return "cancelled", cancelLockedOrder(ctx, tx, orderID, "payment_failed")
}

// Verify without holding a database connection over the network call. A committed
// outbox event retries after timeouts, process restarts or a local commit failure.
func (s *Service) VerifyPendingPayment(ctx context.Context, id string) (string, error) {
	var authority, provider, status, orderID, orderStatus string
	var amount int64
	var credentials []byte
	err := s.DB.QueryRow(ctx, `SELECT p.authority,pp.code,p.amount_rial,p.status,o.id::text,o.status,p.credential_snapshot FROM payments p JOIN payment_providers pp ON pp.id=p.provider_id JOIN orders o ON o.id=p.order_id WHERE p.id=$1`, id).Scan(&authority, &provider, &amount, &status, &orderID, &orderStatus, &credentials)
	if err != nil || status != "pending" {
		return orderStatus, err
	}
	var verifyErr error
	if verifier, ok := s.Payment.(interface {
		VerifyPaymentSnapshot(context.Context, string, string, string, int64, []byte) error
	}); ok {
		verifyErr = verifier.VerifyPaymentSnapshot(ctx, id, provider, authority, amount, credentials)
	} else if verifier, ok := s.Payment.(interface {
		VerifyForProvider(context.Context, string, string, int64) error
	}); ok {
		verifyErr = verifier.VerifyForProvider(ctx, provider, authority, amount)
	} else {
		verifyErr = s.Payment.Verify(ctx, authority, amount)
	}
	if verifyErr != nil && !errors.Is(verifyErr, payment.ErrDeclined) {
		return "", verifyErr
	}

	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	if err = tx.QueryRow(ctx, `SELECT status FROM orders WHERE id=$1 FOR UPDATE`, orderID).Scan(&orderStatus); err != nil {
		return "", err
	}
	if err = tx.QueryRow(ctx, `SELECT status FROM payments WHERE id=$1`, id).Scan(&status); err != nil {
		return "", err
	}
	if status != "pending" {
		return orderStatus, nil
	}
	if orderStatus != "pending_payment" {
		// Historical orders can have multiple gateway sessions. Keep a second
		// verified charge visible for reconciliation without selling stock again.
		if verifyErr == nil {
			if _, err = tx.Exec(ctx, `UPDATE payments SET provider_response=COALESCE(provider_response,'{}')||'{"observed_success":true}'::jsonb,updated_at=now() WHERE id=$1`, id); err != nil {
				return "", err
			}
			if err = tx.Commit(ctx); err != nil {
				return "", err
			}
			return "", fmt.Errorf("additional verified payment %s for order %s requires reconciliation", id, orderID)
		}
		_, err = tx.Exec(ctx, `UPDATE payments SET status='failed',updated_at=now() WHERE id=$1`, id)
	} else if verifyErr != nil {
		orderStatus, err = failPaymentAttempt(ctx, tx, orderID, id)
	} else {
		err = settleOrder(ctx, tx, orderID, id)
		orderStatus = "paid"
	}
	if err != nil {
		return "", err
	}
	return orderStatus, tx.Commit(ctx)
}
