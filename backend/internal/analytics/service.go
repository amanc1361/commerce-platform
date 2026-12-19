package analytics

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type Summary struct {
	Orders           int64 `json:"orders"`
	Units            int64 `json:"units"`
	RevenueRial      int64 `json:"revenue_rial"`
	AverageOrderRial int64 `json:"average_order_rial"`
}

type DailyPoint struct {
	Day         string `json:"day"`
	Orders      int64  `json:"orders"`
	Units       int64  `json:"units"`
	RevenueRial int64  `json:"revenue_rial"`
}

type StatusCount struct {
	Status string `json:"status"`
	Count  int64  `json:"count"`
}

type TopProduct struct {
	ProductID   string `json:"product_id"`
	Slug        string `json:"slug"`
	Name        string `json:"name"`
	Views       int64  `json:"views"`
	UnitsSold   int64  `json:"units_sold"`
	RevenueRial int64  `json:"revenue_rial"`
}

type OperationsHealth struct {
	PendingOutbox        int64 `json:"pending_outbox"`
	FailedOutbox         int64 `json:"failed_outbox"`
	OldestPendingSeconds int64 `json:"oldest_pending_seconds"`
	AuditLast24Hours     int64 `json:"audit_last_24_hours"`
	StalePayments        int64 `json:"stale_payments"`
}

type Snapshot struct {
	ReceivedRial    int64            `json:"received_rial"`
	RefundedRial    int64            `json:"refunded_rial"`
	NetReceivedRial int64            `json:"net_received_rial"`
	PeriodDays      int              `json:"period_days"`
	Summary         Summary          `json:"summary"`
	Daily           []DailyPoint     `json:"daily"`
	OrderStatuses   []StatusCount    `json:"order_statuses"`
	TopProducts     []TopProduct     `json:"top_products"`
	Operations      OperationsHealth `json:"operations"`
}

type Service struct{ DB *pgxpool.Pool }

func NormalizeDays(days int) int {
	if days < 7 {
		return 7
	}
	if days > 90 {
		return 90
	}
	return days
}

func (s *Service) Snapshot(ctx context.Context, days int) (Snapshot, error) {
	days = NormalizeDays(days)
	result := Snapshot{PeriodDays: days, Daily: []DailyPoint{}, OrderStatuses: []StatusCount{}, TopProducts: []TopProduct{}}

	rows, err := s.DB.Query(ctx, `
		WITH clock AS (
			SELECT (now() AT TIME ZONE 'Asia/Tehran')::date AS today,
                (((now() AT TIME ZONE 'Asia/Tehran')::date-$1::int+1)::timestamp AT TIME ZONE 'Asia/Tehran') AS start_at
		), calendar AS (
			SELECT generate_series((today-$1::int+1)::timestamp,today::timestamp,interval '1 day')::date AS day FROM clock
		), order_totals AS (
			SELECT (created_at AT TIME ZONE 'Asia/Tehran')::date AS day,
			       count(*) AS orders, COALESCE(sum(total_rial),0) AS revenue
			FROM orders
			WHERE status IN ('paid','processing','shipped','delivered')
			  AND created_at >= (SELECT start_at FROM clock)
			GROUP BY 1
		), item_totals AS (
			SELECT (o.created_at AT TIME ZONE 'Asia/Tehran')::date AS day,
			       COALESCE(sum(oi.quantity),0) AS units
			FROM orders o JOIN order_items oi ON oi.order_id=o.id
			WHERE o.status IN ('paid','processing','shipped','delivered')
			  AND o.created_at >= (SELECT start_at FROM clock)
			GROUP BY 1
		)
		SELECT to_char(c.day,'YYYY-MM-DD'),COALESCE(o.orders,0),COALESCE(i.units,0),COALESCE(o.revenue,0)
		FROM calendar c LEFT JOIN order_totals o USING(day) LEFT JOIN item_totals i USING(day)
		ORDER BY c.day`, days)
	if err != nil {
		return result, err
	}
	for rows.Next() {
		var point DailyPoint
		if err = rows.Scan(&point.Day, &point.Orders, &point.Units, &point.RevenueRial); err != nil {
			rows.Close()
			return result, err
		}
		result.Daily = append(result.Daily, point)
		result.Summary.Orders += point.Orders
		result.Summary.Units += point.Units
		result.Summary.RevenueRial += point.RevenueRial
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return result, err
	}
	rows.Close()
	if result.Summary.Orders > 0 {
		result.Summary.AverageOrderRial = result.Summary.RevenueRial / result.Summary.Orders
	}

	err = s.DB.QueryRow(ctx, `WITH period AS (
    SELECT (((now() AT TIME ZONE 'Asia/Tehran')::date - ($1::int - 1))::timestamp AT TIME ZONE 'Asia/Tehran') AS start_at
  ) SELECT
    (SELECT COALESCE(sum(p.amount_rial+CASE WHEN pp.code='wallet' THEN 0 ELSE o.wallet_rial END),0) FROM payments p JOIN orders o ON o.id=p.order_id JOIN payment_providers pp ON pp.id=p.provider_id,period WHERE verified_at BETWEEN start_at AND now()),
    (SELECT COALESCE(sum(amount_rial),0) FROM refunds,period WHERE status='succeeded' AND created_at BETWEEN start_at AND now())`, days).Scan(&result.ReceivedRial, &result.RefundedRial)
	if err != nil {
		return result, err
	}
	result.NetReceivedRial = result.ReceivedRial - result.RefundedRial

	rows, err = s.DB.Query(ctx, `SELECT status::text,count(*) FROM orders GROUP BY status ORDER BY count(*) DESC,status`)
	if err != nil {
		return result, err
	}
	for rows.Next() {
		var item StatusCount
		if err = rows.Scan(&item.Status, &item.Count); err != nil {
			rows.Close()
			return result, err
		}
		result.OrderStatuses = append(result.OrderStatuses, item)
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return result, err
	}
	rows.Close()

	rows, err = s.DB.Query(ctx, `
		SELECT p.id::text,p.slug,p.name,COALESCE(sum(s.views),0),COALESCE(sum(s.units_sold),0),COALESCE(sum(s.revenue_rial),0)
		FROM product_daily_stats s JOIN products p ON p.id=s.product_id
		WHERE s.day>=(now() AT TIME ZONE 'Asia/Tehran')::date-$1::int+1
		GROUP BY p.id,p.slug,p.name
		ORDER BY sum(s.revenue_rial) DESC,sum(s.units_sold) DESC,sum(s.views) DESC,p.name
		LIMIT 8`, days)
	if err != nil {
		return result, err
	}
	for rows.Next() {
		var item TopProduct
		if err = rows.Scan(&item.ProductID, &item.Slug, &item.Name, &item.Views, &item.UnitsSold, &item.RevenueRial); err != nil {
			rows.Close()
			return result, err
		}
		result.TopProducts = append(result.TopProducts, item)
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return result, err
	}
	rows.Close()

	err = s.DB.QueryRow(ctx, `
		SELECT
			count(*) FILTER(WHERE processed_at IS NULL),
			count(*) FILTER(WHERE processed_at IS NULL AND last_error IS NOT NULL),
			COALESCE(EXTRACT(EPOCH FROM now()-min(created_at) FILTER(WHERE processed_at IS NULL))::bigint,0),
			(SELECT count(*) FROM audit_logs WHERE created_at>=now()-interval '24 hours'),
			(SELECT count(*) FROM payments WHERE status IN ('initiated','pending') AND created_at<now()-interval '15 minutes')
		FROM outbox_events`).Scan(&result.Operations.PendingOutbox, &result.Operations.FailedOutbox, &result.Operations.OldestPendingSeconds, &result.Operations.AuditLast24Hours, &result.Operations.StalePayments)
	return result, err
}

func TehranDay(now time.Time) string {
	location, err := time.LoadLocation("Asia/Tehran")
	if err != nil {
		return now.UTC().Format("2006-01-02")
	}
	return now.In(location).Format("2006-01-02")
}
