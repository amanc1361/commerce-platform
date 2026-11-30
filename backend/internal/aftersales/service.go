package aftersales

import (
	"commerce-platform/backend/internal/stocktrace"
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrNotFound          = errors.New("return not found")
	ErrInvalid           = errors.New("invalid return request")
	ErrConflict          = errors.New("return conflict")
	ErrInvalidTransition = errors.New("invalid return transition")
)

type Service struct{ DB *pgxpool.Pool }

func New(db *pgxpool.Pool) *Service { return &Service{DB: db} }

type ItemInput struct {
	OrderItemID string `json:"order_item_id"`
	Quantity    int    `json:"quantity"`
}

type Item struct {
	OrderItemID     string `json:"order_item_id"`
	ProductName     string `json:"product_name"`
	VariantTitle    string `json:"variant_title"`
	SKU             string `json:"sku"`
	Quantity        int    `json:"quantity"`
	OrderedQuantity int    `json:"ordered_quantity"`
	UnitPriceRial   int64  `json:"unit_price_rial"`
}

type Refund struct {
	ID                string    `json:"id"`
	Status            string    `json:"status"`
	AmountRial        int64     `json:"amount_rial"`
	ProviderReference string    `json:"provider_reference"`
	CreatedAt         time.Time `json:"created_at"`
}

type Return struct {
	ReceivedCodes     []stocktrace.ReceivedLine `json:"received_codes,omitempty"`
	StockTrace        []stocktrace.Line         `json:"stock_trace,omitempty"`
	ID                string                    `json:"id"`
	OrderID           string                    `json:"order_id"`
	OrderNumber       int64                     `json:"order_number"`
	UserID            string                    `json:"user_id,omitempty"`
	CustomerName      string                    `json:"customer_name,omitempty"`
	CustomerPhone     string                    `json:"customer_phone,omitempty"`
	Status            string                    `json:"status"`
	Reason            string                    `json:"reason"`
	CreatedAt         time.Time                 `json:"created_at"`
	Items             []Item                    `json:"items"`
	Refunds           []Refund                  `json:"refunds"`
	MaxRefundableRial int64                     `json:"max_refundable_rial"`
}

type Page struct {
	Items  []Return `json:"items"`
	Total  int64    `json:"total"`
	Limit  int      `json:"limit"`
	Offset int      `json:"offset"`
}

func (s *Service) CustomerReturns(ctx context.Context, userID string) ([]Return, error) {
	rows, err := s.DB.Query(ctx, `SELECT id::text FROM returns WHERE user_id=$1 ORDER BY created_at DESC,id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := []string{}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	items := make([]Return, 0, len(ids))
	for _, id := range ids {
		item, e := s.returnDetail(ctx, id, userID)
		if e != nil {
			return nil, e
		}
		items = append(items, item)
	}
	return items, nil
}

func (s *Service) Create(ctx context.Context, userID, orderID, reason string, inputs []ItemInput) (Return, error) {
	reason = strings.TrimSpace(reason)
	if len(reason) < 5 || len(reason) > 1000 || len(inputs) == 0 || len(inputs) > 50 {
		return Return{}, ErrInvalid
	}
	seen := map[string]bool{}
	for _, input := range inputs {
		if input.OrderItemID == "" || input.Quantity < 1 || seen[input.OrderItemID] {
			return Return{}, ErrInvalid
		}
		seen[input.OrderItemID] = true
	}
	tx, err := s.DB.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.Serializable})
	if err != nil {
		return Return{}, err
	}
	defer tx.Rollback(ctx)
	var status string
	if err = tx.QueryRow(ctx, `SELECT status::text FROM orders WHERE id=$1 AND user_id=$2 FOR UPDATE`, orderID, userID).Scan(&status); errors.Is(err, pgx.ErrNoRows) {
		return Return{}, ErrNotFound
	}
	if err != nil {
		return Return{}, err
	}
	if status != "delivered" && status != "partially_refunded" {
		return Return{}, ErrConflict
	}
	var returnID string
	if err = tx.QueryRow(ctx, `INSERT INTO returns(order_id,user_id,reason)VALUES($1,$2,$3)RETURNING id::text`, orderID, userID, reason).Scan(&returnID); err != nil {
		return Return{}, err
	}
	for _, input := range inputs {
		var ordered, claimed int
		err = tx.QueryRow(ctx, `SELECT oi.quantity,COALESCE((SELECT sum(ri.quantity) FROM return_items ri JOIN returns r ON r.id=ri.return_id WHERE ri.order_item_id=oi.id AND r.status NOT IN('rejected','cancelled')),0) FROM order_items oi WHERE oi.id=$1 AND oi.order_id=$2`, input.OrderItemID, orderID).Scan(&ordered, &claimed)
		if errors.Is(err, pgx.ErrNoRows) || input.Quantity > ordered-claimed {
			return Return{}, ErrConflict
		}
		if err != nil {
			return Return{}, err
		}
		if _, err = tx.Exec(ctx, `INSERT INTO return_items(return_id,order_item_id,quantity)VALUES($1,$2,$3)`, returnID, input.OrderItemID, input.Quantity); err != nil {
			return Return{}, err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return Return{}, err
	}
	return s.returnDetail(ctx, returnID, userID)
}

func (s *Service) Cancel(ctx context.Context, userID, id string) (Return, error) {
	tag, err := s.DB.Exec(ctx, `UPDATE returns SET status='cancelled' WHERE id=$1 AND user_id=$2 AND status='requested'`, id, userID)
	if err != nil {
		return Return{}, err
	}
	if tag.RowsAffected() == 0 {
		return Return{}, ErrConflict
	}
	return s.returnDetail(ctx, id, userID)
}

func (s *Service) AdminReturns(ctx context.Context, status string, limit, offset int) (Page, error) {
	page := Page{Items: []Return{}, Limit: limit, Offset: offset}
	if err := s.DB.QueryRow(ctx, `SELECT count(*) FROM returns WHERE ($1='' OR status=$1)`, status).Scan(&page.Total); err != nil {
		return page, err
	}
	rows, err := s.DB.Query(ctx, `SELECT id::text FROM returns WHERE ($1='' OR status=$1) ORDER BY created_at DESC,id LIMIT $2 OFFSET $3`, status, limit, offset)
	if err != nil {
		return page, err
	}
	defer rows.Close()
	ids := []string{}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			return page, err
		}
		ids = append(ids, id)
	}
	for _, id := range ids {
		item, e := s.returnDetail(ctx, id, "")
		if e != nil {
			return page, e
		}
		page.Items = append(page.Items, item)
	}
	return page, rows.Err()
}

func (s *Service) AdminReturn(ctx context.Context, id string) (Return, error) {
	return s.returnDetail(ctx, id, "")
}

func (s *Service) returnDetail(ctx context.Context, id, userID string) (Return, error) {
	var out Return
	err := s.DB.QueryRow(ctx, `SELECT r.id::text,r.order_id::text,o.number,r.user_id::text,trim(COALESCE(u.first_name,'')||' '||COALESCE(u.last_name,'')),COALESCE(u.phone,''),r.status,COALESCE(r.reason,''),r.created_at FROM returns r JOIN orders o ON o.id=r.order_id JOIN users u ON u.id=r.user_id WHERE r.id=$1 AND ($2='' OR r.user_id::text=$2)`, id, userID).Scan(&out.ID, &out.OrderID, &out.OrderNumber, &out.UserID, &out.CustomerName, &out.CustomerPhone, &out.Status, &out.Reason, &out.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, ErrNotFound
	}
	if err != nil {
		return out, err
	}
	if out.Status == "received" || out.Status == "completed" {
		out.ReceivedCodes, err = stocktrace.Received(ctx, s.DB, id)
	} else if out.Status == "approved" {
		out.StockTrace, err = stocktrace.Lines(ctx, s.DB, out.OrderID)
	}
	if err != nil {
		return out, err
	}
	rows, err := s.DB.Query(ctx, `SELECT oi.id::text,oi.product_name,COALESCE(oi.variant_title,''),oi.sku,ri.quantity,oi.quantity,oi.unit_price_rial FROM return_items ri JOIN order_items oi ON oi.id=ri.order_item_id WHERE ri.return_id=$1 ORDER BY oi.id`, id)
	if err != nil {
		return out, err
	}
	out.Items = []Item{}
	for rows.Next() {
		var item Item
		if err = rows.Scan(&item.OrderItemID, &item.ProductName, &item.VariantTitle, &item.SKU, &item.Quantity, &item.OrderedQuantity, &item.UnitPriceRial); err != nil {
			rows.Close()
			return out, err
		}
		out.Items = append(out.Items, item)
		out.MaxRefundableRial += item.UnitPriceRial * int64(item.Quantity)
	}
	rows.Close()
	rows, err = s.DB.Query(ctx, `SELECT id::text,status,amount_rial,COALESCE(provider_reference,''),created_at FROM refunds WHERE return_id=$1 ORDER BY created_at DESC`, id)
	if err != nil {
		return out, err
	}
	out.Refunds = []Refund{}
	for rows.Next() {
		var item Refund
		if err = rows.Scan(&item.ID, &item.Status, &item.AmountRial, &item.ProviderReference, &item.CreatedAt); err != nil {
			rows.Close()
			return out, err
		}
		out.Refunds = append(out.Refunds, item)
	}
	rows.Close()
	return out, nil
}

var transitions = map[string]map[string]bool{"requested": {"approved": true, "rejected": true, "cancelled": true}, "approved": {"received": true, "cancelled": true}, "received": {"completed": true}}

func (s *Service) Transition(ctx context.Context, id, target string, restock bool, selections ...stocktrace.Selection) (Return, error) {
	if target == "" {
		return Return{}, ErrInvalidTransition
	}
	tx, err := s.DB.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.Serializable})
	if err != nil {
		return Return{}, err
	}
	defer tx.Rollback(ctx)
	var current string
	if err = tx.QueryRow(ctx, `SELECT status FROM returns WHERE id=$1 FOR UPDATE`, id).Scan(&current); errors.Is(err, pgx.ErrNoRows) {
		return Return{}, ErrNotFound
	}
	if err != nil {
		return Return{}, err
	}
	if !transitions[current][target] {
		return Return{}, ErrInvalidTransition
	}
	if target == "completed" {
		var refundableSettled bool
		if err = tx.QueryRow(ctx, `SELECT o.total_rial=0 OR EXISTS(SELECT 1 FROM refunds WHERE return_id=r.id AND status='succeeded')
			FROM returns r JOIN orders o ON o.id=r.order_id WHERE r.id=$1`, id).Scan(&refundableSettled); err != nil {
			return Return{}, err
		}
		if !refundableSettled {
			return Return{}, ErrConflict
		}
	}
	if target == "received" {
		var checked stocktrace.Selection
		if len(selections) > 0 {
			checked = selections[0]
		}
		if err = stocktrace.Receive(ctx, tx, id, checked, restock); err != nil {
			return Return{}, err
		}
	}
	if target == "received" && restock {
		rows, e := tx.Query(ctx, `SELECT oi.id::text,oi.variant_id::text,ri.quantity FROM return_items ri JOIN order_items oi ON oi.id=ri.order_item_id WHERE ri.return_id=$1 AND oi.variant_id IS NOT NULL`, id)
		if e != nil {
			return Return{}, e
		}
		type stock struct {
			item, variant string
			quantity      int
		}
		stocks := []stock{}
		for rows.Next() {
			var x stock
			if e = rows.Scan(&x.item, &x.variant, &x.quantity); e != nil {
				rows.Close()
				return Return{}, e
			}
			stocks = append(stocks, x)
		}
		rows.Close()
		for _, x := range stocks {
			var tag pgconn.CommandTag
			if tag, e = tx.Exec(ctx, `UPDATE inventory SET on_hand=on_hand+$2,updated_at=now() WHERE variant_id=$1`, x.variant, x.quantity); e != nil {
				return Return{}, e
			}
			if tag.RowsAffected() != 1 {
				return Return{}, ErrConflict
			}
			if _, e = tx.Exec(ctx, `INSERT INTO inventory_movements(variant_id,order_item_id,delta,reason)VALUES($1,$2,$3,'return_received')`, x.variant, x.item, x.quantity); e != nil {
				return Return{}, e
			}
		}
	}
	if _, err = tx.Exec(ctx, `UPDATE returns SET status=$2 WHERE id=$1`, id, target); err != nil {
		return Return{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Return{}, err
	}
	return s.returnDetail(ctx, id, "")
}

func (s *Service) Refund(ctx context.Context, returnID string, amount int64, status, reference, idempotency string, destinations ...bool) (Return, error) {
	toWallet := len(destinations) > 0 && destinations[0]
	if toWallet {
		if status != "succeeded" {
			return Return{}, ErrInvalid
		}
		reference = "کیف پول"
	}
	status = strings.TrimSpace(status)
	reference = strings.TrimSpace(reference)
	idempotency = strings.TrimSpace(idempotency)
	if amount <= 0 || (status != "succeeded" && status != "failed") || len(idempotency) < 8 || status == "succeeded" && reference == "" {
		return Return{}, ErrInvalid
	}
	tx, err := s.DB.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.Serializable})
	if err != nil {
		return Return{}, err
	}
	defer tx.Rollback(ctx)
	var returnStatus, orderID, paymentID string
	var orderTotal, paymentAmount, itemMaximum, committed, returnCommitted int64
	err = tx.QueryRow(ctx, `SELECT r.status,r.order_id::text,p.id::text,o.total_rial,p.amount_rial,(SELECT COALESCE(sum(ri.quantity*oi.unit_price_rial),0) FROM return_items ri JOIN order_items oi ON oi.id=ri.order_item_id WHERE ri.return_id=r.id),(SELECT COALESCE(sum(rf.amount_rial),0) FROM refunds rf JOIN payments rp ON rp.id=rf.payment_id WHERE rp.order_id=o.id AND rf.status IN('pending','succeeded')),(SELECT COALESCE(sum(amount_rial),0) FROM refunds WHERE return_id=r.id AND status IN('pending','succeeded')) FROM returns r JOIN orders o ON o.id=r.order_id JOIN LATERAL(SELECT id,amount_rial FROM payments WHERE order_id=o.id AND status IN('succeeded','partially_refunded','refunded') ORDER BY verified_at DESC NULLS LAST,created_at DESC LIMIT 1)p ON true WHERE r.id=$1 FOR UPDATE OF r,o,p`, returnID).Scan(&returnStatus, &orderID, &paymentID, &orderTotal, &paymentAmount, &itemMaximum, &committed, &returnCommitted)
	if errors.Is(err, pgx.ErrNoRows) {
		return Return{}, ErrNotFound
	}
	if err != nil {
		return Return{}, err
	}
	var sameRequest bool
	err = tx.QueryRow(ctx, `SELECT return_id=$2 AND amount_rial=$3 AND status=$4 AND COALESCE(provider_reference,'')=$5 AND to_wallet=$6
      FROM refunds WHERE idempotency_key=$1`, idempotency, returnID, amount, status, reference, toWallet).Scan(&sameRequest)
	if err == nil {
		if !sameRequest {
			return Return{}, ErrConflict
		}
		if err = tx.Commit(ctx); err != nil {
			return Return{}, err
		}
		return s.returnDetail(ctx, returnID, "")
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return Return{}, err
	}
	if returnStatus != "received" || amount > itemMaximum-returnCommitted || amount > orderTotal-committed {
		return Return{}, ErrConflict
	}
	if toWallet {
		var userID string
		if err = tx.QueryRow(ctx, `SELECT o.user_id::text FROM orders o,wallet_settings ws WHERE o.id=$1 AND (ws.enabled OR o.wallet_rial>0)`, orderID).Scan(&userID); err != nil {
			return Return{}, ErrConflict
		}
		if _, err = tx.Exec(ctx, `INSERT INTO wallets(user_id) VALUES($1) ON CONFLICT DO NOTHING`, userID); err != nil {
			return Return{}, err
		}
		if _, err = tx.Exec(ctx, `INSERT INTO wallet_entries(user_id,amount,reason,request_key,order_id) VALUES($1,$2,'مرجوعی سفارش',$3,$4)`, userID, amount, "refund:"+idempotency, orderID); err != nil {
			return Return{}, err
		}
	} else if status == "succeeded" {
		var remaining int64
		if err = tx.QueryRow(ctx, `SELECT total_rial-wallet_rial-COALESCE((SELECT sum(f.amount_rial) FROM refunds f JOIN payments p ON p.id=f.payment_id WHERE p.order_id=o.id AND f.status='succeeded' AND NOT f.to_wallet),0) FROM orders o WHERE o.id=$1`, orderID).Scan(&remaining); err != nil {
			return Return{}, err
		}
		if amount > remaining {
			return Return{}, ErrConflict
		}
	}
	_, err = tx.Exec(ctx, `INSERT INTO refunds(payment_id,return_id,amount_rial,status,provider_reference,idempotency_key,to_wallet)VALUES($1,$2,$3,$4,NULLIF($5,''),$6,$7)`, paymentID, returnID, amount, status, reference, idempotency, toWallet)
	if err != nil {
		return Return{}, ErrConflict
	}
	if status == "succeeded" {
		var paymentRefunded, orderRefunded int64
		if err = tx.QueryRow(ctx, `SELECT COALESCE(sum(f.amount_rial),0) FROM refunds f JOIN payments p ON p.id=f.payment_id JOIN payment_providers pp ON pp.id=p.provider_id WHERE payment_id=$1 AND f.status='succeeded' AND (NOT f.to_wallet OR pp.code='wallet')`, paymentID).Scan(&paymentRefunded); err != nil {
			return Return{}, err
		}
		paymentStatus := "succeeded"
		if paymentRefunded > 0 {
			paymentStatus = "partially_refunded"
		}
		if paymentRefunded >= paymentAmount {
			paymentStatus = "refunded"
		}
		if _, err = tx.Exec(ctx, `UPDATE payments SET status=$2,updated_at=now() WHERE id=$1`, paymentID, paymentStatus); err != nil {
			return Return{}, err
		}
		if err = tx.QueryRow(ctx, `SELECT COALESCE(sum(rf.amount_rial),0) FROM refunds rf JOIN payments p ON p.id=rf.payment_id WHERE p.order_id=$1 AND rf.status='succeeded'`, orderID).Scan(&orderRefunded); err != nil {
			return Return{}, err
		}
		orderStatus := "partially_refunded"
		if orderRefunded >= orderTotal {
			orderStatus = "refunded"
		}
		if _, err = tx.Exec(ctx, `UPDATE orders SET status=$2,updated_at=now() WHERE id=$1`, orderID, orderStatus); err != nil {
			return Return{}, err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return Return{}, err
	}
	return s.returnDetail(ctx, returnID, "")
}
