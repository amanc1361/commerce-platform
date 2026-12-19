package integrations

import (
	"context"
	"errors"

	"commerce-platform/backend/internal/payment"
	"github.com/jackc/pgx/v5"
)

type boundPayment struct {
	payment.Provider
	snapshot []byte
}

func (p boundPayment) CredentialSnapshot() []byte { return append([]byte(nil), p.snapshot...) }

func (s *Service) VerifyPaymentSnapshot(ctx context.Context, id, provider, authority string, amount int64, snapshot []byte) error {
	if provider != "zibal" && provider != "mock" {
		return errors.New("unsupported credential snapshot provider")
	}
	if len(snapshot) == 0 {
		if provider == "mock" {
			return payment.Mock{}.Verify(ctx, authority, amount)
		}
		var err error
		snapshot, err = s.bindLegacyPayment(ctx, id)
		if err != nil {
			return err
		}
	}
	if provider != "zibal" {
		return errors.New("unsupported credential snapshot provider")
	}
	plain, err := s.decrypt(snapshot)
	if err != nil {
		return errors.New("payment credential snapshot cannot be read")
	}
	return payment.Zibal{Merchant: string(plain)}.Verify(ctx, authority, amount)
}

func (s *Service) bindLegacyPayment(ctx context.Context, id string) ([]byte, error) {
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(77031052)"); err != nil {
		return nil, err
	}
	var snapshot []byte
	if err = tx.QueryRow(ctx, "SELECT credential_snapshot FROM payments WHERE id=$1 FOR UPDATE", id).Scan(&snapshot); err != nil {
		return nil, err
	}
	if len(snapshot) == 0 {
		err = tx.QueryRow(ctx, "SELECT secret_config FROM integration_settings WHERE kind='payment'").Scan(&snapshot)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
		if len(snapshot) == 0 {
			if s.defaults.ZibalMerchant == "" {
				return nil, errors.New("legacy payment credentials are missing")
			}
			snapshot, err = s.encrypt([]byte(s.defaults.ZibalMerchant))
			if err != nil {
				return nil, err
			}
		}
		if _, err = tx.Exec(ctx, "UPDATE payments SET credential_snapshot=$2 WHERE id=$1", id, snapshot); err != nil {
			return nil, err
		}
	}
	return snapshot, tx.Commit(ctx)
}

// Freeze unresolved legacy attempts before replacing global credentials. New
// attempts carry the encrypted credentials of their actual provider instance.
func (s *Service) savePayment(ctx context.Context, actor string, input Update) (View, error) {
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return View{}, err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(77031052)"); err != nil {
		return View{}, err
	}
	var stored []byte
	err = tx.QueryRow(ctx, "SELECT secret_config FROM integration_settings WHERE kind='payment'").Scan(&stored)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return View{}, err
	}
	legacy := stored
	if len(legacy) == 0 && s.defaults.ZibalMerchant != "" {
		legacy, err = s.encrypt([]byte(s.defaults.ZibalMerchant))
		if err != nil {
			return View{}, err
		}
	}
	var open bool
	if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM payments p JOIN payment_providers pp ON pp.id=p.provider_id WHERE pp.code='zibal' AND p.status IN ('initiated','pending') AND p.credential_snapshot IS NULL)`).Scan(&open); err != nil {
		return View{}, err
	}
	if open && len(legacy) == 0 {
		return View{}, errors.New("ابتدا پرداخت‌های بازِ فاقد اطلاعات درگاه قبلی را تعیین تکلیف کنید")
	}
	if len(legacy) > 0 {
		if _, err = tx.Exec(ctx, `UPDATE payments p SET credential_snapshot=$1 FROM payment_providers pp WHERE pp.id=p.provider_id AND pp.code='zibal' AND p.status IN ('initiated','pending') AND p.credential_snapshot IS NULL`, legacy); err != nil {
			return View{}, err
		}
	}
	next := stored
	if input.Secret != "" {
		next, err = s.encrypt([]byte(input.Secret))
		if err != nil {
			return View{}, err
		}
	}
	if _, err = tx.Exec(ctx, `INSERT INTO integration_settings(kind,provider,is_enabled,public_config,secret_config,updated_by,updated_at) VALUES('payment',$1,$2,$3,$4,$5,now()) ON CONFLICT(kind) DO UPDATE SET provider=excluded.provider,is_enabled=excluded.is_enabled,public_config=excluded.public_config,secret_config=excluded.secret_config,updated_by=excluded.updated_by,updated_at=now()`, input.Provider, input.Enabled, input.Config, next, actor); err != nil {
		return View{}, err
	}
	if input.Enabled {
		tag, e := tx.Exec(ctx, "UPDATE payment_providers SET is_active=true WHERE code=$1", input.Provider)
		if e != nil {
			return View{}, e
		}
		if tag.RowsAffected() != 1 {
			return View{}, errors.New("درگاه انتخاب‌شده ثبت نشده است")
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return View{}, err
	}
	return s.Get(ctx, "payment")
}
