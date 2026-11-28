package reviews

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrNotFound    = errors.New("review not found")
	ErrInvalid     = errors.New("invalid review")
	ErrNotEligible = errors.New("review requires a delivered purchase")
)

type Service struct{ DB *pgxpool.Pool }

func New(db *pgxpool.Pool) *Service { return &Service{DB: db} }

type Review struct {
	ID               string    `json:"id"`
	ProductID        string    `json:"product_id"`
	ProductSlug      string    `json:"product_slug,omitempty"`
	ProductName      string    `json:"product_name,omitempty"`
	Rating           int       `json:"rating"`
	Title            string    `json:"title"`
	Body             string    `json:"body"`
	Status           string    `json:"status,omitempty"`
	AdminReply       string    `json:"admin_reply,omitempty"`
	ReviewerName     string    `json:"reviewer_name,omitempty"`
	VerifiedPurchase bool      `json:"verified_purchase"`
	CreatedAt        time.Time `json:"created_at"`
	UpdatedAt        time.Time `json:"updated_at,omitempty"`
}

type Summary struct {
	Count   int64   `json:"count"`
	Average float64 `json:"average"`
}

type PublicPage struct {
	Items   []Review `json:"items"`
	Summary Summary  `json:"summary"`
	Limit   int      `json:"limit"`
	Offset  int      `json:"offset"`
}

type AdminPage struct {
	Items  []Review `json:"items"`
	Total  int64    `json:"total"`
	Limit  int      `json:"limit"`
	Offset int      `json:"offset"`
}

type Input struct {
	Rating int    `json:"rating"`
	Title  string `json:"title"`
	Body   string `json:"body"`
}

func normalizeInput(input Input) (Input, error) {
	input.Title = strings.TrimSpace(input.Title)
	input.Body = strings.TrimSpace(input.Body)
	if input.Rating < 1 || input.Rating > 5 || len([]rune(input.Title)) > 120 || len([]rune(input.Body)) < 10 || len([]rune(input.Body)) > 3000 {
		return input, ErrInvalid
	}
	return input, nil
}

func (s *Service) Public(ctx context.Context, slug string, limit, offset int) (PublicPage, error) {
	page := PublicPage{Items: []Review{}, Limit: limit, Offset: offset}
	var productID string
	if err := s.DB.QueryRow(ctx, `SELECT id::text FROM products WHERE slug=$1 AND state='active'`, slug).Scan(&productID); errors.Is(err, pgx.ErrNoRows) {
		return page, ErrNotFound
	} else if err != nil {
		return page, err
	}
	if err := s.DB.QueryRow(ctx, `SELECT approved_count,CASE WHEN approved_count=0 THEN 0 ELSE round(rating_sum::numeric/approved_count,1)::float8 END FROM product_rating_summary WHERE product_id=$1`, productID).Scan(&page.Summary.Count, &page.Summary.Average); errors.Is(err, pgx.ErrNoRows) {
		page.Summary = Summary{}
	} else if err != nil {
		return page, err
	}
	rows, err := s.DB.Query(ctx, `SELECT r.id::text,r.product_id::text,r.rating,COALESCE(r.title,''),COALESCE(r.body,''),COALESCE(r.admin_reply,''),CASE WHEN COALESCE(u.first_name,'')='' THEN 'خریدار دایسون‌کالا' ELSE u.first_name END,r.created_at,r.updated_at FROM reviews r JOIN users u ON u.id=r.user_id WHERE r.product_id=$1 AND r.status='approved' ORDER BY r.created_at DESC,r.id LIMIT $2 OFFSET $3`, productID, limit, offset)
	if err != nil {
		return page, err
	}
	defer rows.Close()
	for rows.Next() {
		var item Review
		if err = rows.Scan(&item.ID, &item.ProductID, &item.Rating, &item.Title, &item.Body, &item.AdminReply, &item.ReviewerName, &item.CreatedAt, &item.UpdatedAt); err != nil {
			return page, err
		}
		item.VerifiedPurchase = true
		page.Items = append(page.Items, item)
	}
	return page, rows.Err()
}

func (s *Service) Mine(ctx context.Context, userID string) ([]Review, error) {
	rows, err := s.DB.Query(ctx, `SELECT r.id::text,r.product_id::text,p.slug,p.name,r.rating,COALESCE(r.title,''),COALESCE(r.body,''),r.status,COALESCE(r.admin_reply,''),r.created_at,r.updated_at FROM reviews r JOIN products p ON p.id=r.product_id WHERE r.user_id=$1 ORDER BY r.updated_at DESC,r.id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Review{}
	for rows.Next() {
		var item Review
		if err = rows.Scan(&item.ID, &item.ProductID, &item.ProductSlug, &item.ProductName, &item.Rating, &item.Title, &item.Body, &item.Status, &item.AdminReply, &item.CreatedAt, &item.UpdatedAt); err != nil {
			return nil, err
		}
		item.VerifiedPurchase = true
		items = append(items, item)
	}
	return items, rows.Err()
}

func (s *Service) Upsert(ctx context.Context, userID, productID string, input Input) (Review, error) {
	input, err := normalizeInput(input)
	if err != nil {
		return Review{}, err
	}
	var orderItemID string
	err = s.DB.QueryRow(ctx, `SELECT oi.id::text FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN product_variants v ON v.id=oi.variant_id JOIN products p ON p.id=v.product_id WHERE o.user_id=$1 AND p.id=$2 AND p.state='active' AND o.status IN('delivered','partially_refunded','refunded') ORDER BY o.created_at DESC,oi.id LIMIT 1`, userID, productID).Scan(&orderItemID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Review{}, ErrNotEligible
	}
	if err != nil {
		return Review{}, err
	}
	var id string
	err = s.DB.QueryRow(ctx, `INSERT INTO reviews(product_id,user_id,order_item_id,rating,title,body,status,admin_reply) VALUES($1,$2,$3,$4,NULLIF($5,''),$6,'pending',NULL) ON CONFLICT(product_id,user_id) DO UPDATE SET order_item_id=excluded.order_item_id,rating=excluded.rating,title=excluded.title,body=excluded.body,status='pending',admin_reply=NULL,updated_at=now() RETURNING id::text`, productID, userID, orderItemID, input.Rating, input.Title, input.Body).Scan(&id)
	if err != nil {
		return Review{}, err
	}
	return s.mineByID(ctx, userID, id)
}

func (s *Service) mineByID(ctx context.Context, userID, id string) (Review, error) {
	var item Review
	err := s.DB.QueryRow(ctx, `SELECT r.id::text,r.product_id::text,p.slug,p.name,r.rating,COALESCE(r.title,''),COALESCE(r.body,''),r.status,COALESCE(r.admin_reply,''),r.created_at,r.updated_at FROM reviews r JOIN products p ON p.id=r.product_id WHERE r.id=$1 AND r.user_id=$2`, id, userID).Scan(&item.ID, &item.ProductID, &item.ProductSlug, &item.ProductName, &item.Rating, &item.Title, &item.Body, &item.Status, &item.AdminReply, &item.CreatedAt, &item.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return item, ErrNotFound
	}
	item.VerifiedPurchase = true
	return item, err
}

func (s *Service) Admin(ctx context.Context, status, query string, limit, offset int) (AdminPage, error) {
	page := AdminPage{Items: []Review{}, Limit: limit, Offset: offset}
	status = strings.TrimSpace(status)
	query = strings.TrimSpace(query)
	if status != "" && status != "pending" && status != "approved" && status != "rejected" {
		return page, ErrInvalid
	}
	where := `WHERE ($1='' OR r.status=$1) AND ($2='' OR p.name ILIKE '%'||$2||'%' OR COALESCE(r.title,'') ILIKE '%'||$2||'%')`
	if err := s.DB.QueryRow(ctx, `SELECT count(*) FROM reviews r JOIN products p ON p.id=r.product_id `+where, status, query).Scan(&page.Total); err != nil {
		return page, err
	}
	rows, err := s.DB.Query(ctx, `SELECT r.id::text,r.product_id::text,p.slug,p.name,r.rating,COALESCE(r.title,''),COALESCE(r.body,''),r.status,COALESCE(r.admin_reply,''),CASE WHEN trim(COALESCE(u.first_name,'')||' '||COALESCE(u.last_name,''))='' THEN COALESCE(u.phone,'') ELSE trim(COALESCE(u.first_name,'')||' '||COALESCE(u.last_name,'')) END,r.created_at,r.updated_at FROM reviews r JOIN products p ON p.id=r.product_id JOIN users u ON u.id=r.user_id `+where+` ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,r.created_at DESC,r.id LIMIT $3 OFFSET $4`, status, query, limit, offset)
	if err != nil {
		return page, err
	}
	defer rows.Close()
	for rows.Next() {
		var item Review
		if err = rows.Scan(&item.ID, &item.ProductID, &item.ProductSlug, &item.ProductName, &item.Rating, &item.Title, &item.Body, &item.Status, &item.AdminReply, &item.ReviewerName, &item.CreatedAt, &item.UpdatedAt); err != nil {
			return page, err
		}
		item.VerifiedPurchase = true
		page.Items = append(page.Items, item)
	}
	return page, rows.Err()
}

func (s *Service) Moderate(ctx context.Context, id, status, reply string) (Review, error) {
	status = strings.TrimSpace(status)
	reply = strings.TrimSpace(reply)
	if status != "approved" && status != "rejected" || len([]rune(reply)) > 1000 {
		return Review{}, ErrInvalid
	}
	var item Review
	err := s.DB.QueryRow(ctx, `UPDATE reviews SET status=$2,admin_reply=NULLIF($3,''),updated_at=now() WHERE id=$1 RETURNING id::text,product_id::text,rating,COALESCE(title,''),COALESCE(body,''),status,COALESCE(admin_reply,''),created_at,updated_at`, id, status, reply).Scan(&item.ID, &item.ProductID, &item.Rating, &item.Title, &item.Body, &item.Status, &item.AdminReply, &item.CreatedAt, &item.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return item, ErrNotFound
	}
	item.VerifiedPurchase = true
	return item, err
}
