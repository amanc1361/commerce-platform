package commerce

import (
	"context"
	"errors"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

// ReconcilePayment records an operator's completed bank investigation. It never
// initiates a refund or declares an unverified payment successful.
func (s *Service) ReconcilePayment(ctx context.Context, id, actor, outcome, reference, note string) error {
	reference, note = strings.TrimSpace(reference), strings.TrimSpace(note)
	if (outcome != "not_charged" && outcome != "refunded_external") || utf8.RuneCountInString(reference) < 1 || utf8.RuneCountInString(reference) > 160 || utf8.RuneCountInString(note) < 10 || utf8.RuneCountInString(note) > 2000 {
		return ErrConflict
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var orderID, orderStatus, status string
	var observed, running bool
	err = tx.QueryRow(ctx, `SELECT o.id::text,o.status FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.id=$1 FOR UPDATE OF o`, id).Scan(&orderID, &orderStatus)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	var previousOutcome, previousReference, previousNote string
	err = tx.QueryRow(ctx, "SELECT outcome,bank_reference,note FROM payment_reconciliations WHERE payment_id=$1", id).Scan(&previousOutcome, &previousReference, &previousNote)
	if err == nil {
		if outcome != previousOutcome || reference != previousReference || note != previousNote {
			return ErrConflict
		}
		return nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	err = tx.QueryRow(ctx, `SELECT status,COALESCE((provider_response->>'observed_success')::boolean,false) FROM payments WHERE id=$1 FOR UPDATE`, id).Scan(&status, &observed)
	if err != nil {
		return err
	}
	if status != "pending" && status != "initiated" {
		return ErrConflict
	}
	if outcome == "not_charged" && observed {
		return ErrConflict
	}
	if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM outbox_events WHERE topic='payment.verify' AND aggregate_id=$1 AND processed_at IS NULL AND locked_at>now()-interval '5 minutes')`, id).Scan(&running); err != nil {
		return err
	}
	if running {
		return ErrConflict
	}
	if _, err = tx.Exec(ctx, `INSERT INTO payment_reconciliations(payment_id,actor_id,outcome,bank_reference,note) VALUES($1,$2,$3,$4,$5)`, id, actor, outcome, reference, note); err != nil {
		return err
	}
	status = "failed"
	if outcome == "refunded_external" {
		status = "refunded"
	}
	if _, err = tx.Exec(ctx, `UPDATE payments SET status=$2,provider_response=COALESCE(provider_response,'{}')||jsonb_build_object('reconciliation',$3::text),updated_at=now() WHERE id=$1`, id, status, outcome); err != nil {
		return err
	}
	if orderStatus == "pending_payment" {
		var open bool
		if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM payments WHERE order_id=$1 AND status IN ('initiated','pending'))`, orderID).Scan(&open); err != nil {
			return err
		}
		if !open {
			if err = cancelLockedOrder(ctx, tx, orderID, "bank_reconciliation"); err != nil {
				return err
			}
		}
	}
	if _, err = tx.Exec(ctx, `UPDATE outbox_events SET processed_at=now(),locked_at=NULL,suspended_at=NULL,last_error=NULL WHERE topic='payment.verify' AND aggregate_id=$1 AND processed_at IS NULL`, id); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO payment_events(payment_id,event_type,payload) VALUES($1,'reconciled',jsonb_build_object('outcome',$2::text,'bank_reference',$3::text,'actor',$4::text))`, id, outcome, reference, actor); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,metadata) VALUES($1,'payment.reconcile','payment',$2,jsonb_build_object('outcome',$3::text,'bank_reference',$4::text,'note',$5::text))`, actor, id, outcome, reference, note); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
