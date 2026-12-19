package commerce

import (
	"commerce-platform/backend/internal/changehistory"
	"commerce-platform/backend/internal/stocktrace"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"commerce-platform/backend/internal/payment"
	"commerce-platform/backend/internal/promotions"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrNotFound = errors.New("not found")
var ErrOutOfStock = errors.New("out of stock")
var ErrEmptyCart = errors.New("empty cart")
var ErrConflict = errors.New("conflict")

type Service struct {
	DB                        *pgxpool.Pool
	Payment                   payment.Provider
	PaymentName, PublicAPIURL string
	AppOrigin                 string
	Promotions                *promotions.Service
}
type CartItem struct {
	Kind            string `json:"kind"`
	RequiresAddress bool   `json:"requires_address"`
	SaleStepGrams   int    `json:"sale_step_grams,omitempty"`
	VariantID       string `json:"variant_id"`
	ProductID       string `json:"product_id"`
	Slug            string `json:"slug"`
	Name            string `json:"name"`
	Model           string `json:"model,omitempty"`
	VariantTitle    string `json:"variant_title,omitempty"`
	Image           string `json:"image"`
	Quantity        int    `json:"quantity"`
	Available       int    `json:"available"`
	UnitPriceRial   int64  `json:"unit_price_rial"`
	TotalRial       int64  `json:"total_rial"`
}
type Cart struct {
	ID           string     `json:"id"`
	Items        []CartItem `json:"items"`
	SubtotalRial int64      `json:"subtotal_rial"`
	ItemCount    int        `json:"item_count"`
}
type Address struct {
	ID            string `json:"id"`
	Title         string `json:"title"`
	RecipientName string `json:"recipient_name"`
	Phone         string `json:"phone"`
	Province      string `json:"province"`
	City          string `json:"city"`
	Address       string `json:"address"`
	PostalCode    string `json:"postal_code"`
}
type ShippingMethod struct {
	PayOnDelivery bool   `json:"pay_on_delivery"`
	Code          string `json:"code"`
	Title         string `json:"title"`
	Description   string `json:"description"`
	PriceRial     int64  `json:"price_rial"`
}
type Order struct {
	ShippingPayOnDelivery bool              `json:"shipping_pay_on_delivery"`
	HasFulfillments       bool              `json:"has_fulfillments"`
	StockTrace            []stocktrace.Line `json:"stock_trace,omitempty"`
	WalletRial            int64             `json:"wallet_rial"`
	ID                    string            `json:"id"`
	Number                int64             `json:"number"`
	Status                string            `json:"status"`
	SubtotalRial          int64             `json:"subtotal_rial"`
	ShippingRial          int64             `json:"shipping_rial"`
	DiscountRial          int64             `json:"discount_rial"`
	TotalRial             int64             `json:"total_rial"`
	ShippingMethod        string            `json:"shipping_method"`
	TrackingCode          string            `json:"tracking_code,omitempty"`
	PaymentStatus         string            `json:"payment_status,omitempty"`
	CreatedAt             time.Time         `json:"created_at"`
	PaymentURL            string            `json:"payment_url,omitempty"`
	Address               *Address          `json:"address,omitempty"`
	Items                 []OrderItem       `json:"items,omitempty"`
}
type OrderItem struct {
	ID            string `json:"id"`
	VariantID     string `json:"variant_id,omitempty"`
	ProductName   string `json:"product_name"`
	VariantTitle  string `json:"variant_title,omitempty"`
	SKU           string `json:"sku"`
	UnitPriceRial int64  `json:"unit_price_rial"`
	Quantity      int    `json:"quantity"`
	LineTotalRial int64  `json:"line_total_rial"`
}
type Profile struct {
	ID        string `json:"id"`
	Phone     string `json:"phone"`
	FirstName string `json:"first_name"`
	LastName  string `json:"last_name"`
	Role      string `json:"role"`
}

func (s *Service) Profile(ctx context.Context, userID string) (Profile, error) {
	var p Profile
	err := s.DB.QueryRow(ctx, `SELECT u.id::text,COALESCE(u.phone,''),COALESCE(u.first_name,''),COALESCE(u.last_name,''),COALESCE((SELECT r.code FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id ORDER BY CASE r.code WHEN 'administrator' THEN 1 WHEN 'catalog_manager' THEN 2 WHEN 'order_manager' THEN 3 ELSE 4 END LIMIT 1),'customer') FROM users u WHERE u.id=$1 AND u.is_active`, userID).Scan(&p.ID, &p.Phone, &p.FirstName, &p.LastName, &p.Role)
	if errors.Is(err, pgx.ErrNoRows) {
		return p, ErrNotFound
	}
	return p, err
}
func (s *Service) UpdateProfile(ctx context.Context, userID, first, last string) (Profile, error) {
	_, err := s.DB.Exec(ctx, `UPDATE users SET first_name=$2,last_name=$3,updated_at=now() WHERE id=$1`, userID, first, last)
	if err != nil {
		return Profile{}, err
	}
	return s.Profile(ctx, userID)
}
func (s *Service) Addresses(ctx context.Context, userID string) ([]Address, error) {
	rows, err := s.DB.Query(ctx, `SELECT id::text,COALESCE(title,''),recipient_name,phone,province,city,street_address,COALESCE(postal_code,'') FROM addresses WHERE user_id=$1 ORDER BY created_at DESC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Address{}
	for rows.Next() {
		var a Address
		if err = rows.Scan(&a.ID, &a.Title, &a.RecipientName, &a.Phone, &a.Province, &a.City, &a.Address, &a.PostalCode); err != nil {
			return nil, err
		}
		items = append(items, a)
	}
	return items, rows.Err()
}
func (s *Service) CreateAddress(ctx context.Context, userID string, a Address) (Address, error) {
	err := s.DB.QueryRow(ctx, `INSERT INTO addresses(user_id,title,recipient_name,phone,province,city,street_address,postal_code)VALUES($1,NULLIF($2,''),$3,$4,$5,$6,$7,NULLIF($8,''))RETURNING id::text`, userID, a.Title, a.RecipientName, a.Phone, a.Province, a.City, a.Address, a.PostalCode).Scan(&a.ID)
	return a, err
}
func (s *Service) DeleteAddress(ctx context.Context, userID, id string) error {
	tag, err := s.DB.Exec(ctx, `DELETE FROM addresses WHERE id=$1 AND user_id=$2`, id, userID)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return err
}

func (s *Service) ensureCart(ctx context.Context, userID string) (string, error) {
	var id string
	err := s.DB.QueryRow(ctx, `INSERT INTO carts(user_id)VALUES($1)ON CONFLICT(user_id)WHERE status='active' AND user_id IS NOT NULL DO UPDATE SET updated_at=now() RETURNING id::text`, userID).Scan(&id)
	return id, err
}
func (s *Service) Cart(ctx context.Context, userID string) (Cart, error) {
	id, err := s.ensureCart(ctx, userID)
	if err != nil {
		return Cart{}, err
	}
	return s.cartByID(ctx, id)
}
func (s *Service) cartByID(ctx context.Context, id string) (Cart, error) {
	rows, err := s.DB.Query(ctx, `SELECT v.id::text,p.id::text,p.slug,p.name,COALESCE(p.model,''),v.title,COALESCE(v.sale_step_grams,0),COALESCE(media.url,''),ci.quantity,cart_bulk_capacity(ci.cart_id,v.id,GREATEST(COALESCE(i.on_hand-i.reserved,0),0)),vp.price_rial,p.kind,(p.kind='physical' OR (p.kind='service' AND p.fulfillment_config->>'mode'='onsite')) FROM cart_items ci JOIN product_variants v ON v.id=ci.variant_id JOIN products p ON p.id=v.product_id JOIN variant_prices vp ON vp.variant_id=v.id LEFT JOIN inventory i ON i.variant_id=v.id LEFT JOIN LATERAL(SELECT url FROM product_media WHERE product_id=p.id AND kind='image' AND (variant_id=v.id OR variant_id IS NULL)ORDER BY (variant_id=v.id)DESC,is_primary DESC,position LIMIT 1)media ON true WHERE ci.cart_id=$1 AND p.state='active' AND v.is_active ORDER BY p.name`, id)
	if err != nil {
		return Cart{}, err
	}
	defer rows.Close()
	cart := Cart{ID: id, Items: []CartItem{}}
	for rows.Next() {
		var i CartItem
		if err = rows.Scan(&i.VariantID, &i.ProductID, &i.Slug, &i.Name, &i.Model, &i.VariantTitle, &i.SaleStepGrams, &i.Image, &i.Quantity, &i.Available, &i.UnitPriceRial, &i.Kind, &i.RequiresAddress); err != nil {
			return Cart{}, err
		}
		i.TotalRial = i.UnitPriceRial * int64(i.Quantity)
		cart.Items = append(cart.Items, i)
		cart.SubtotalRial += i.TotalRial
		cart.ItemCount += i.Quantity
	}
	return cart, rows.Err()
}
func (s *Service) AddCartItem(ctx context.Context, userID, productID, requestedVariantID string, quantity int) (Cart, error) {
	if quantity < 1 || quantity > 1000000 {
		return Cart{}, ErrConflict
	}
	cartID, err := s.ensureCart(ctx, userID)
	if err != nil {
		return Cart{}, err
	}
	var variantID string
	var available, cap int
	err = s.DB.QueryRow(ctx, `SELECT v.id::text,cart_bulk_capacity($3,v.id,i.on_hand-i.reserved),CASE WHEN v.sale_step_grams IS NULL THEN 20 ELSE 1000000 END FROM product_variants v JOIN products p ON p.id=v.product_id JOIN variant_prices vp ON vp.variant_id=v.id JOIN inventory i ON i.variant_id=v.id WHERE p.id=$1 AND p.state='active' AND v.is_active AND vp.price_rial>0 AND ($2='' OR v.id::text=$2) ORDER BY v.created_at LIMIT 1`, productID, requestedVariantID, cartID).Scan(&variantID, &available, &cap)
	if errors.Is(err, pgx.ErrNoRows) {
		return Cart{}, ErrNotFound
	}
	if err != nil {
		return Cart{}, err
	}
	if available < quantity || quantity > cap {
		return Cart{}, ErrOutOfStock
	}
	tag, err := s.DB.Exec(ctx, `INSERT INTO cart_items(cart_id,variant_id,quantity)VALUES($1,$2,$3)ON CONFLICT(cart_id,variant_id)DO UPDATE SET quantity=cart_items.quantity+excluded.quantity WHERE cart_items.quantity+excluded.quantity<=$4`, cartID, variantID, quantity, min(cap, available))
	if err == nil && tag.RowsAffected() == 0 {
		return Cart{}, ErrOutOfStock
	}
	if err != nil {
		return Cart{}, err
	}
	return s.Cart(ctx, userID)
}
func (s *Service) SetCartItem(ctx context.Context, userID, variantID string, quantity int) (Cart, error) {
	cartID, err := s.ensureCart(ctx, userID)
	if err != nil {
		return Cart{}, err
	}
	if quantity <= 0 {
		_, err = s.DB.Exec(ctx, `DELETE FROM cart_items WHERE cart_id=$1 AND variant_id=$2`, cartID, variantID)
	} else {
		var available int
		err = s.DB.QueryRow(ctx, `SELECT cart_bulk_capacity($2,variant_id,on_hand-reserved) FROM inventory WHERE variant_id=$1`, variantID, cartID).Scan(&available)
		if errors.Is(err, pgx.ErrNoRows) {
			return Cart{}, ErrNotFound
		}
		if err == nil && available < quantity {
			return Cart{}, ErrOutOfStock
		}
		if err == nil {
			tag, e := s.DB.Exec(ctx, `UPDATE cart_items SET quantity=$3 WHERE cart_id=$1 AND variant_id=$2`, cartID, variantID, quantity)
			err = e
			if e == nil && tag.RowsAffected() == 0 {
				return Cart{}, ErrNotFound
			}
		}
	}
	if err != nil {
		return Cart{}, err
	}
	return s.Cart(ctx, userID)
}

func (s *Service) Wishlist(ctx context.Context, userID string) ([]map[string]any, error) {
	rows, err := s.DB.Query(ctx, `SELECT p.id::text,p.slug,p.name,COALESCE(p.model,''),COALESCE(media.url,''),cl.min_price_rial,COALESCE(cl.is_available,false) FROM wishlists w JOIN products p ON p.id=w.product_id LEFT JOIN catalog_listing cl ON cl.product_id=p.id LEFT JOIN LATERAL(SELECT url FROM product_media WHERE product_id=p.id AND kind='image'ORDER BY is_primary DESC,position LIMIT 1)media ON true WHERE w.user_id=$1 AND p.state='active' ORDER BY w.created_at DESC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var id, slug, name, model, image string
		var price *int64
		var available bool
		if err = rows.Scan(&id, &slug, &name, &model, &image, &price, &available); err != nil {
			return nil, err
		}
		items = append(items, map[string]any{"id": id, "slug": slug, "name": name, "model": model, "image": image, "price_rial": price, "available": available})
	}
	return items, rows.Err()
}
func (s *Service) SetWishlist(ctx context.Context, userID, productID string, add bool) error {
	if add {
		tag, err := s.DB.Exec(ctx, `INSERT INTO wishlists(user_id,product_id) SELECT $1,id FROM products WHERE id=$2 AND state='active' ON CONFLICT(user_id,product_id) DO UPDATE SET product_id=EXCLUDED.product_id`, userID, productID)
		if err == nil && tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return err
	}
	_, err := s.DB.Exec(ctx, `DELETE FROM wishlists WHERE user_id=$1 AND product_id=$2`, userID, productID)
	return err
}
func shippingPrice(base int64, freeFrom *int64, subtotal int64) int64 {
	if freeFrom != nil && subtotal >= *freeFrom {
		return 0
	}
	return base
}

func NormalizeShippingProvince(value string) string {
	return strings.ToLower(strings.Join(strings.Fields(strings.NewReplacer("ي", "ی", "ك", "ک", "\u200c", " ").Replace(value)), " "))
}

func (s *Service) ShippingMethods(ctx context.Context, subtotal int64, destination ...string) ([]ShippingMethod, error) {
	var province string
	if len(destination) > 0 {
		province = NormalizeShippingProvince(destination[0])
	}
	rows, err := s.DB.Query(ctx, `SELECT code,name,delivery_note,base_price_rial,free_from_subtotal_rial,pay_on_delivery FROM shipping_methods
		WHERE is_active AND (cardinality(provinces)=0 OR $1=ANY(provinces)) ORDER BY name`, province)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []ShippingMethod{}
	for rows.Next() {
		var m ShippingMethod
		var freeFrom *int64
		if err = rows.Scan(&m.Code, &m.Title, &m.Description, &m.PriceRial, &freeFrom, &m.PayOnDelivery); err != nil {
			return nil, err
		}
		m.PriceRial = shippingPrice(m.PriceRial, freeFrom, subtotal)
		items = append(items, m)
	}
	return items, rows.Err()
}

func (s *Service) PromotionQuote(ctx context.Context, userID, code, shippingCode string, addressIDs ...string) (promotions.Quote, error) {
	if s.Promotions == nil {
		return promotions.Quote{}, promotions.ErrInvalid
	}
	cart, err := s.Cart(ctx, userID)
	if err != nil {
		return promotions.Quote{}, err
	}
	if len(cart.Items) == 0 {
		return promotions.Quote{}, ErrEmptyCart
	}
	var shipping int64
	var freeFrom *int64
	var province string
	if len(addressIDs) > 0 && addressIDs[0] != "" {
		err = s.DB.QueryRow(ctx, `SELECT province FROM addresses WHERE id::text=$1 AND user_id=$2`, addressIDs[0], userID).Scan(&province)
		if errors.Is(err, pgx.ErrNoRows) {
			return promotions.Quote{}, ErrNotFound
		}
		if err != nil {
			return promotions.Quote{}, err
		}
	}
	physical := false
	for _, item := range cart.Items {
		if item.Kind == "physical" {
			physical = true
		}
	}
	if physical {
		if err = s.DB.QueryRow(ctx, `SELECT base_price_rial,free_from_subtotal_rial FROM shipping_methods
		WHERE code=$1 AND is_active AND (cardinality(provinces)=0 OR $2=ANY(provinces))`, shippingCode, NormalizeShippingProvince(province)).Scan(&shipping, &freeFrom); errors.Is(err, pgx.ErrNoRows) {
			return promotions.Quote{}, ErrNotFound
		}
		if err != nil {
			return promotions.Quote{}, err
		}
	}
	lines := make([]promotions.Line, 0, len(cart.Items))
	for _, item := range cart.Items {
		lines = append(lines, promotions.Line{ProductID: item.ProductID, Subtotal: item.TotalRial, Quantity: func() int {
			if item.SaleStepGrams > 0 {
				return 0
			}
			return item.Quantity
		}()})
	}
	return s.Promotions.Quote(ctx, userID, code, cart.SubtotalRial, shippingPrice(shipping, freeFrom, cart.SubtotalRial), lines)
}

func (s *Service) CreateOrder(ctx context.Context, userID, addressID, shippingCode, promotionCode, note, idempotency string) (Order, error) {
	return s.CreateOrderWithAttribution(ctx, userID, addressID, shippingCode, promotionCode, note, idempotency, "")
}

func (s *Service) CreateOrderWithAttribution(ctx context.Context, userID, addressID, shippingCode, promotionCode, note, idempotency, torobClickID string, walletAmounts ...int64) (Order, error) {
	return s.createOrder(ctx, userID, addressID, shippingCode, promotionCode, note, idempotency, torobClickID, nil, walletAmounts...)
}

func (s *Service) createOrder(ctx context.Context, userID, addressID, shippingCode, promotionCode, note, idempotency, torobClickID string, manual *manualOrderRequest, walletAmounts ...int64) (Order, error) {
	if idempotency == "" {
		return Order{}, ErrConflict
	}
	if manual == nil {
		if existing, err := s.orderByKey(ctx, userID, idempotency); err == nil {
			return existing, nil
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return Order{}, err
		}
	}

	tx, err := s.DB.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.Serializable})
	if err != nil {
		return Order{}, err
	}
	defer tx.Rollback(ctx)
	var a Address
	if manual != nil {
		ctx = changehistory.WithActor(ctx, manual.actorID)
		if err = changehistory.SetActor(ctx, tx); err != nil {
			return Order{}, err
		}
		userID, err = manualCustomer(ctx, tx, manual.input.Phone, manual.input.Address.RecipientName)
		if err != nil {
			return Order{}, err
		}
		a = manual.input.Address
	} else if addressID != "" {
		if err = tx.QueryRow(ctx, `SELECT id::text,COALESCE(title,''),recipient_name,phone,province,city,street_address,COALESCE(postal_code,'') FROM addresses WHERE id=$1 AND user_id=$2`, addressID, userID).Scan(&a.ID, &a.Title, &a.RecipientName, &a.Phone, &a.Province, &a.City, &a.Address, &a.PostalCode); errors.Is(err, pgx.ErrNoRows) {
			return Order{}, ErrNotFound
		}
		if err != nil {
			return Order{}, err
		}
	}

	snapshot, _ := json.Marshal(a)
	var cartID string
	if manual == nil {
		if err = tx.QueryRow(ctx, `SELECT id::text FROM carts WHERE user_id=$1 AND status='active' FOR UPDATE`, userID).Scan(&cartID); errors.Is(err, pgx.ErrNoRows) {
			return Order{}, ErrEmptyCart
		}
		if err != nil {
			return Order{}, err
		}
	}

	type line struct {
		variant, product, name, title, sku, kind, serviceMode string
		qty                                                   int
		bundleUnits                                           bool
		price                                                 int64
	}
	lines := []line{}
	source := "cart_items ci"
	condition := "ci.cart_id=$1"
	var sourceValue any = cartID
	if manual != nil {
		source = "jsonb_to_recordset($1::jsonb) AS ci(variant_id uuid,quantity int)"
		condition = "true"
		items, _ := json.Marshal(manual.input.Items)
		sourceValue = items
	}
	rows, err := tx.Query(ctx, `SELECT v.id::text,p.id::text,p.name,CASE WHEN v.sale_step_grams IS NULL THEN v.title ELSE concat(v.title,' · ',v.sale_step_grams,' گرم') END,v.sku,ci.quantity,vp.price_rial,i.on_hand-i.reserved,p.kind,coalesce(p.fulfillment_config->>'mode','remote'),v.sale_step_grams IS NULL FROM `+source+` JOIN product_variants v ON v.id=ci.variant_id JOIN products p ON p.id=v.product_id JOIN variant_prices vp ON vp.variant_id=v.id JOIN inventory i ON i.variant_id=v.id WHERE `+condition+` AND p.state='active' AND v.is_active ORDER BY v.id FOR UPDATE OF i FOR SHARE OF p`, sourceValue)
	if err != nil {
		return Order{}, err
	}
	var subtotal int64
	for rows.Next() {
		var l line
		var available int
		if err = rows.Scan(&l.variant, &l.product, &l.name, &l.title, &l.sku, &l.qty, &l.price, &available, &l.kind, &l.serviceMode, &l.bundleUnits); err != nil {
			rows.Close()
			return Order{}, err
		}
		if l.price <= 0 || available < l.qty {
			rows.Close()
			return Order{}, ErrOutOfStock
		}
		if l.qty < 1 || l.price > math.MaxInt64/int64(l.qty) || subtotal > math.MaxInt64-l.price*int64(l.qty) {
			rows.Close()
			return Order{}, ErrConflict
		}
		subtotal += l.price * int64(l.qty)
		lines = append(lines, l)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return Order{}, err
	}
	if manual != nil && len(lines) != len(manual.input.Items) {
		return Order{}, ErrOutOfStock
	}
	if len(lines) == 0 {
		return Order{}, ErrEmptyCart
	}
	physical, requiresAddress := false, false
	for _, l := range lines {
		if l.kind == "physical" {
			physical = true
			requiresAddress = true
		}
		if l.kind == "service" && l.serviceMode == "onsite" {
			requiresAddress = true
		}
	}
	if requiresAddress && (a.RecipientName == "" || a.Address == "" || a.Province == "" || a.City == "") {
		return Order{}, ErrConflict
	}
	if !requiresAddress && a.RecipientName == "" {
		if err = tx.QueryRow(ctx, `SELECT coalesce(first_name,''),coalesce(phone,'') FROM users WHERE id=$1`, userID).Scan(&a.RecipientName, &a.Phone); err != nil {
			return Order{}, err
		}
	}
	snapshot, _ = json.Marshal(a)
	if manual == nil {
		var count int
		if err = tx.QueryRow(ctx, `SELECT count(*) FROM cart_items WHERE cart_id=$1`, cartID).Scan(&count); err != nil {
			return Order{}, err
		}
		if count != len(lines) {
			return Order{}, ErrOutOfStock
		}
	}
	var shippingID string
	var payOnDelivery bool
	var shipping int64
	var freeFrom *int64
	if physical {
		if err = tx.QueryRow(ctx, `SELECT id::text,base_price_rial,free_from_subtotal_rial,pay_on_delivery FROM shipping_methods
		WHERE code=$1 AND is_active AND (cardinality(provinces)=0 OR $2=ANY(provinces))`, shippingCode, NormalizeShippingProvince(a.Province)).Scan(&shippingID, &shipping, &freeFrom, &payOnDelivery); errors.Is(err, pgx.ErrNoRows) {
			return Order{}, ErrNotFound
		}
		if err != nil {
			return Order{}, err
		}
		shipping = shippingPrice(shipping, freeFrom, subtotal)
	} else {
		shippingCode = "nonphysical"
	}
	if physical && manual != nil && manual.input.ShippingRial != nil {
		if payOnDelivery && *manual.input.ShippingRial != 0 {
			return Order{}, ErrConflict
		}
		shipping = *manual.input.ShippingRial
	}
	if subtotal > math.MaxInt64-shipping {
		return Order{}, ErrConflict
	}
	var promotionQuote promotions.Quote
	if manual == nil && (s.Promotions != nil || strings.TrimSpace(promotionCode) != "") {
		if s.Promotions == nil {
			return Order{}, promotions.ErrInvalid
		}
		promotionLines := make([]promotions.Line, 0, len(lines))
		for _, item := range lines {
			promotionLines = append(promotionLines, promotions.Line{ProductID: item.product, Subtotal: item.price * int64(item.qty), Quantity: func() int {
				if !item.bundleUnits {
					return 0
				}
				return item.qty
			}()})
		}
		promotionQuote, err = promotions.EvaluateForOrder(ctx, tx, userID, promotionCode, subtotal, shipping, promotionLines)
		if err != nil {
			return Order{}, err
		}
	}
	if manual != nil {
		if manual.input.DiscountRial >= subtotal+shipping {
			return Order{}, ErrConflict
		}
		promotionQuote.AmountRial = manual.input.DiscountRial
	}
	var o Order
	o.ShippingPayOnDelivery = payOnDelivery
	if err = tx.QueryRow(ctx, `INSERT INTO orders(user_id,address_snapshot,shipping_method_id,subtotal_rial,shipping_rial,discount_rial,idempotency_key,customer_note,torob_clid,torob_attributed_at,shipping_pay_on_delivery)VALUES($1,$2,NULLIF($3,'')::uuid,$4,$5,$6,$7,NULLIF($8,''),NULLIF($9,''),CASE WHEN NULLIF($9,'') IS NULL THEN NULL ELSE now() END,$10)RETURNING id::text,number,status,total_rial,created_at`, userID, snapshot, shippingID, subtotal, shipping, promotionQuote.AmountRial, idempotency, note, torobClickID, payOnDelivery).Scan(&o.ID, &o.Number, &o.Status, &o.TotalRial, &o.CreatedAt); err != nil {
		return Order{}, err
	}
	var walletAmount int64
	if len(walletAmounts) > 0 {
		walletAmount = walletAmounts[0]
	}
	if walletAmount < 0 || walletAmount > o.TotalRial {
		return Order{}, ErrConflict
	}
	if walletAmount > 0 {
		var allowed bool
		if err = tx.QueryRow(ctx, `SELECT enabled AND COALESCE((SELECT balance FROM wallets WHERE user_id=$1),0)>=$2 FROM wallet_settings`, userID, walletAmount).Scan(&allowed); err != nil {
			return Order{}, err
		}
		if !allowed {
			return Order{}, ErrConflict
		}
		if _, err = tx.Exec(ctx, `INSERT INTO wallet_entries(user_id,amount,reason,order_id,request_key) VALUES($1,$2,'پرداخت سفارش',$3,'order:'||$3::uuid::text)`, userID, -walletAmount, o.ID); err != nil {
			return Order{}, err
		}
		if _, err = tx.Exec(ctx, `UPDATE orders SET wallet_rial=$2 WHERE id=$1`, o.ID, walletAmount); err != nil {
			return Order{}, err
		}
	}
	actor, reason := userID, "checkout"
	if manual != nil {
		actor, reason = manual.actorID, "admin_order"
	}
	if _, err = tx.Exec(ctx, `INSERT INTO order_status_history(order_id,to_status,actor_id,reason)VALUES($1,'pending_payment',$2,$3)`, o.ID, actor, reason); err != nil {
		return Order{}, err
	}
	o.WalletRial = walletAmount
	o.SubtotalRial = subtotal
	o.ShippingRial = shipping
	o.DiscountRial = promotionQuote.AmountRial
	o.ShippingMethod = shippingCode
	if promotionQuote.PromotionID != "" {
		if _, err = tx.Exec(ctx, `INSERT INTO order_discounts(order_id,promotion_id,amount_rial,name_snapshot,kind_snapshot,is_bundle_snapshot)VALUES($1,$2,$3,$4,$5,$6)`, o.ID, promotionQuote.PromotionID, promotionQuote.AmountRial, promotionQuote.Name, promotionQuote.Kind, promotionQuote.IsBundle); err != nil {
			return Order{}, err
		}
		if _, err = tx.Exec(ctx, `INSERT INTO promotion_redemptions(promotion_id,order_id,user_id)VALUES($1,$2,$3)`, promotionQuote.PromotionID, o.ID, userID); err != nil {
			return Order{}, promotions.ErrUsageExhausted
		}
	}
	for _, l := range lines {
		var orderItemID string
		if err = tx.QueryRow(ctx, `INSERT INTO order_items(order_id,variant_id,product_name,variant_title,sku,unit_price_rial,quantity)VALUES($1,$2,$3,$4,$5,$6,$7)RETURNING id::text`, o.ID, l.variant, l.name, l.title, l.sku, l.price, l.qty).Scan(&orderItemID); err != nil {
			return Order{}, err
		}
		tag, e := tx.Exec(ctx, `UPDATE inventory SET reserved=reserved+$2,updated_at=now()WHERE variant_id=$1 AND on_hand-reserved>=$2`, l.variant, l.qty)
		if e != nil || tag.RowsAffected() != 1 {
			return Order{}, ErrOutOfStock
		}
		_, err = tx.Exec(ctx, `INSERT INTO inventory_reservations(order_item_id,variant_id,quantity,expires_at)VALUES($1,$2,$3,now()+interval '30 minutes')`, orderItemID, l.variant, l.qty)
		if err != nil {
			var pg *pgconn.PgError
			if errors.As(err, &pg) && pg.Code == "P3501" {
				return Order{}, ErrOutOfStock
			}
			return Order{}, err
		}
	}
	if manual == nil {
		_, err = tx.Exec(ctx, `UPDATE carts SET status='converted',updated_at=now()WHERE id=$1`, cartID)
		if err != nil {
			return Order{}, err
		}
	}

	if walletAmount == o.TotalRial {
		var payID string
		if walletAmount > 0 {
			if err = tx.QueryRow(ctx, `INSERT INTO payments(order_id,provider_id,amount_rial,status,idempotency_key) SELECT $1,id,$2,'initiated',$3 FROM payment_providers WHERE code='wallet' RETURNING id::text`, o.ID, walletAmount, "wallet:"+o.ID).Scan(&payID); err != nil {
				return Order{}, err
			}
		}
		if err = settleOrder(ctx, tx, o.ID, payID); err != nil {
			return Order{}, err
		}
		o.Status = "paid"
	}
	name := strings.Fields(a.RecipientName)
	if len(name) > 1 && manual == nil {
		first, last := name[0], strings.Join(name[1:], " ")
		if len([]rune(first)) <= 80 && len([]rune(last)) <= 80 {
			_, err = tx.Exec(ctx, `UPDATE users u
				SET first_name=COALESCE(NULLIF(trim(u.first_name),''),$3),
				    last_name=COALESCE(NULLIF(trim(u.last_name),''),$4),updated_at=now()
				WHERE id=$1 AND phone=$2 AND phone_verified_at IS NOT NULL
				  AND (NULLIF(trim(first_name),'') IS NULL OR NULLIF(trim(last_name),'') IS NULL)
				  AND NOT EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND r.code<>'customer')`,
				userID, a.Phone, first, last)
			if err != nil {
				return Order{}, err
			}
		}
	}
	if manual != nil {
		if _, err = tx.Exec(ctx, `INSERT INTO manual_orders(order_id,actor_id,request_hash) VALUES($1,$2,$3)`, o.ID, manual.actorID, manual.hash); err != nil {
			return Order{}, err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return Order{}, err
	}
	if o.Status == "paid" || manual != nil {
		return o, nil
	}
	o.PaymentURL, err = s.startPayment(ctx, o, "payment:"+idempotency)
	if err != nil {
		if cancelErr := s.cancelOrder(ctx, o.ID, "payment_start_failed"); cancelErr != nil {
			return Order{}, cancelErr
		}
		return Order{}, err
	}
	return o, nil
}

type resolvedPayment struct {
	provider payment.Provider
	name     string
}

func (s *Service) resolvePayment(ctx context.Context) (*resolvedPayment, error) {
	if resolver, ok := s.Payment.(interface {
		ResolvePaymentProvider(context.Context) (payment.Provider, string, error)
	}); ok {
		provider, name, err := resolver.ResolvePaymentProvider(ctx)
		if err != nil {
			return nil, err
		}
		return &resolvedPayment{provider: provider, name: name}, nil
	}
	name := s.PaymentName
	if dynamic, ok := s.Payment.(interface{ PaymentProviderName(context.Context) string }); ok {
		name = dynamic.PaymentProviderName(ctx)
	}
	return &resolvedPayment{provider: s.Payment, name: name}, nil
}
func (s *Service) startPayment(ctx context.Context, o Order, key string) (string, error) {
	resolved, resolveErr := s.resolvePayment(ctx)
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	var status string
	if err = tx.QueryRow(ctx, `SELECT status FROM orders WHERE id=$1 FOR UPDATE`, o.ID).Scan(&status); err != nil {
		return "", err
	}
	if status != "pending_payment" {
		return "", ErrConflict
	}
	var valid bool
	if err = tx.QueryRow(ctx, `SELECT count(*)>0 AND bool_and(status='active' AND expires_at>now()) FROM inventory_reservations WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id=$1)`, o.ID).Scan(&valid); err != nil {
		return "", err
	}
	if !valid {
		return "", ErrConflict
	}
	url, err := s.openPayment(ctx, tx, o, key, resolved, resolveErr)
	if err != nil {
		return "", err
	}
	return url, tx.Commit(ctx)
}

// Callers hold the order lock so a retry cannot open a second gateway session.
func (s *Service) openPayment(ctx context.Context, tx pgx.Tx, o Order, key string, resolved *resolvedPayment, resolveErr error) (string, error) {
	var existing, status string
	err := tx.QueryRow(ctx, `SELECT COALESCE(provider_response->>'payment_url',''),status FROM payments WHERE order_id=$1 AND status IN ('initiated','pending') ORDER BY (status='pending') DESC,created_at DESC,id DESC LIMIT 1`, o.ID).Scan(&existing, &status)
	if err == nil {
		if status == "pending" {
			return "", ErrVerificationPending
		}
		return existing, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return "", err
	}
	if resolveErr != nil {
		return "", resolveErr
	}
	providerName := resolved.name
	var payable int64
	if err = tx.QueryRow(ctx, `SELECT total_rial-wallet_rial FROM orders WHERE id=$1`, o.ID).Scan(&payable); err != nil {
		return "", err
	}
	result, err := resolved.provider.Create(ctx, payment.Request{OrderID: o.ID, CallbackURL: strings.TrimRight(s.PublicAPIURL, "/") + "/api/v1/payments/callback", Description: fmt.Sprintf("سفارش %d", o.Number), IdempotencyKey: key, AmountRial: payable})
	if err != nil {
		return "", err
	}
	var paymentID string
	var credentials []byte
	if bound, ok := resolved.provider.(interface{ CredentialSnapshot() []byte }); ok {
		credentials = bound.CredentialSnapshot()
	}
	err = tx.QueryRow(ctx, `INSERT INTO payments(order_id,provider_id,authority,amount_rial,status,idempotency_key,provider_response,credential_snapshot)SELECT $1,id,$2,$3,'initiated',$4,jsonb_build_object('payment_url',$5::text),$7 FROM payment_providers WHERE code=$6 AND is_active RETURNING id::text`, o.ID, result.Authority, payable, key, result.PaymentURL, providerName, credentials).Scan(&paymentID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrConflict
	}
	if err != nil {
		return "", err
	}
	_, err = tx.Exec(ctx, `INSERT INTO payment_events(payment_id,event_type,payload)VALUES($1,'initiated',jsonb_build_object('authority',$2::text))`, paymentID, result.Authority)
	return result.PaymentURL, err
}

func (s *Service) RetryPayment(ctx context.Context, userID, orderID, idempotency string) (Order, error) {
	if strings.TrimSpace(idempotency) == "" {
		return Order{}, ErrConflict
	}
	o, err := s.Order(ctx, userID, orderID)
	if err != nil {
		return Order{}, err
	}
	var manual bool
	if err = s.DB.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM manual_orders WHERE order_id=$1)`, orderID).Scan(&manual); err != nil {
		return Order{}, err
	}
	if manual {
		payment, err := s.StartManualPayment(ctx, orderID, idempotency)
		o.PaymentURL = payment.PaymentURL
		return o, err
	}
	if o.Status != "pending_payment" {
		return Order{}, ErrConflict
	}
	o.PaymentURL, err = s.startPayment(ctx, o, "payment-retry:"+o.ID+":"+idempotency)
	return o, err
}
func (s *Service) orderByKey(ctx context.Context, userID, key string) (Order, error) {
	var o Order
	err := s.DB.QueryRow(ctx, `SELECT o.id::text,o.number,o.status,o.subtotal_rial,o.shipping_rial,o.discount_rial,o.total_rial,o.wallet_rial,COALESCE(sm.code,''),o.shipping_pay_on_delivery,COALESCE((SELECT tracking_code FROM shipments WHERE order_id=o.id ORDER BY created_at DESC LIMIT 1),''),o.created_at,COALESCE(pay.status::text,''),CASE WHEN o.status='pending_payment' AND pay.status='initiated' THEN COALESCE(pay.provider_response->>'payment_url','') ELSE '' END FROM orders o LEFT JOIN shipping_methods sm ON sm.id=o.shipping_method_id LEFT JOIN LATERAL(SELECT status,provider_response FROM payments WHERE order_id=o.id ORDER BY (status='succeeded') DESC,(status='pending') DESC,created_at DESC LIMIT 1)pay ON true WHERE o.user_id=$1 AND o.idempotency_key=$2`, userID, key).Scan(&o.ID, &o.Number, &o.Status, &o.SubtotalRial, &o.ShippingRial, &o.DiscountRial, &o.TotalRial, &o.WalletRial, &o.ShippingMethod, &o.ShippingPayOnDelivery, &o.TrackingCode, &o.CreatedAt, &o.PaymentStatus, &o.PaymentURL)
	return o, err
}
func (s *Service) cancelOrder(ctx context.Context, orderID, reason string) error {
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var status string
	if err = tx.QueryRow(ctx, `SELECT status FROM orders WHERE id=$1 FOR UPDATE`, orderID).Scan(&status); err != nil {
		return err
	}
	if status == "cancelled" {
		return nil
	}
	if status != "pending_payment" {
		return ErrConflict
	}
	var open bool
	if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM payments WHERE order_id=$1 AND status IN ('initiated','pending'))`, orderID).Scan(&open); err != nil {
		return err
	}
	if open {
		return nil
	}
	if err = cancelLockedOrder(ctx, tx, orderID, reason); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func cancelLockedOrder(ctx context.Context, tx pgx.Tx, orderID, reason string) error {
	var err error
	if _, err = tx.Exec(ctx, `UPDATE inventory i SET reserved=GREATEST(0,i.reserved-r.quantity),updated_at=now()FROM inventory_reservations r WHERE r.variant_id=i.variant_id AND r.status='active' AND r.order_item_id IN(SELECT id FROM order_items WHERE order_id=$1)`, orderID); err != nil {
		return err
	}
	reservationStatus := "released"
	if reason == "reservation_expired" {
		reservationStatus = "expired"
	}
	if _, err = tx.Exec(ctx, `UPDATE inventory_reservations SET status=$2,updated_at=now()WHERE status='active' AND order_item_id IN(SELECT id FROM order_items WHERE order_id=$1)`, orderID, reservationStatus); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `UPDATE orders SET status='cancelled',updated_at=now()WHERE id=$1 AND status='pending_payment'`, orderID); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO order_status_history(order_id,from_status,to_status,reason)SELECT id,'pending_payment','cancelled',$2 FROM orders WHERE id=$1 AND status='cancelled' AND NOT EXISTS(SELECT 1 FROM order_status_history WHERE order_id=$1 AND to_status='cancelled')`, orderID, reason); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `WITH changed AS(UPDATE payments SET status=CASE WHEN $2::text='reservation_expired' THEN 'cancelled'::payment_state ELSE 'failed'::payment_state END,provider_response=COALESCE(provider_response,'{}'::jsonb)||jsonb_build_object('reason',$2::text),updated_at=now()WHERE order_id=$1 AND status IN('initiated','pending') RETURNING id,status) INSERT INTO payment_events(payment_id,event_type,payload)SELECT id,status::text,jsonb_build_object('reason',$2::text) FROM changed`, orderID, reason); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `DELETE FROM promotion_redemptions WHERE order_id=$1`, orderID); err != nil {
		return err
	}
	return nil
}
func (s *Service) ReleaseExpiredReservations(ctx context.Context) (int64, error) {
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx)
	rows, err := tx.Query(ctx, `SELECT o.id::text FROM orders o WHERE o.status='pending_payment' AND NOT EXISTS(SELECT 1 FROM payments WHERE order_id=o.id AND status='pending') AND EXISTS(SELECT 1 FROM order_items oi JOIN inventory_reservations r ON r.order_item_id=oi.id WHERE oi.order_id=o.id AND r.status='active' AND r.expires_at<=now()) FOR UPDATE OF o`)
	if err != nil {
		return 0, err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			rows.Close()
			return 0, err
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return 0, err
	}
	var released int64
	for _, id := range ids {
		// Recheck after acquiring the order lock in case a callback claimed it.
		var verifying bool
		if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM payments WHERE order_id=$1 AND status='pending')`, id).Scan(&verifying); err != nil {
			return 0, err
		}
		if verifying {
			continue
		}
		// A missing browser callback is not evidence that the bank did not charge.
		// Claim real gateway attempts for verification before releasing any stock.
		claimed, claimErr := tx.Exec(ctx, `WITH claimed AS (
		  UPDATE payments p SET status='pending',updated_at=now()
		  FROM payment_providers pp WHERE p.provider_id=pp.id AND p.order_id=$1
		    AND p.status='initiated' AND pp.code NOT IN ('mock','wallet')
		  RETURNING p.id
		) INSERT INTO outbox_events(topic,aggregate_id,payload)
		SELECT 'payment.verify',id,'{"reason":"missing_callback"}'::jsonb FROM claimed`, id)
		if claimErr != nil {
			return 0, claimErr
		}
		if claimed.RowsAffected() > 0 {
			continue
		}
		if err = cancelLockedOrder(ctx, tx, id, "reservation_expired"); err != nil {
			return 0, err
		}
		released++
	}
	if err = tx.Commit(ctx); err != nil {
		return 0, err
	}
	return released, nil
}
func (s *Service) Orders(ctx context.Context, userID string) ([]Order, error) {
	return s.OrderPage(ctx, userID, "", nil, 0)
}
func (s *Service) OrderPage(ctx context.Context, userID, query string, limit *int, offset int) ([]Order, error) {
	rows, err := s.DB.Query(ctx, `SELECT o.id::text,o.number,o.status,o.subtotal_rial,o.shipping_rial,o.discount_rial,o.total_rial,o.wallet_rial,COALESCE(sm.code,''),o.shipping_pay_on_delivery,COALESCE((SELECT tracking_code FROM shipments WHERE order_id=o.id ORDER BY created_at DESC LIMIT 1),''),o.created_at,COALESCE(pay.status::text,''),CASE WHEN o.status='pending_payment' AND pay.status='initiated' THEN COALESCE(pay.provider_response->>'payment_url','') ELSE '' END,EXISTS(SELECT 1 FROM order_items oi JOIN order_item_fulfillments f ON f.order_item_id=oi.id WHERE oi.order_id=o.id) FROM orders o LEFT JOIN shipping_methods sm ON sm.id=o.shipping_method_id LEFT JOIN LATERAL(SELECT status,provider_response FROM payments WHERE order_id=o.id ORDER BY (status='succeeded') DESC,(status='pending') DESC,created_at DESC LIMIT 1)pay ON true WHERE o.user_id=$1 AND o.number::text LIKE $2 ORDER BY o.created_at DESC,o.id LIMIT $3 OFFSET $4`, userID, "%"+query+"%", limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Order{}
	for rows.Next() {
		var o Order
		if err = rows.Scan(&o.ID, &o.Number, &o.Status, &o.SubtotalRial, &o.ShippingRial, &o.DiscountRial, &o.TotalRial, &o.WalletRial, &o.ShippingMethod, &o.ShippingPayOnDelivery, &o.TrackingCode, &o.CreatedAt, &o.PaymentStatus, &o.PaymentURL, &o.HasFulfillments); err != nil {
			return nil, err
		}
		items = append(items, o)
	}
	return items, rows.Err()
}
func (s *Service) Order(ctx context.Context, userID, id string) (Order, error) {
	var o Order
	var snapshot []byte
	err := s.DB.QueryRow(ctx, `SELECT o.id::text,o.number,o.status,o.subtotal_rial,o.shipping_rial,o.discount_rial,o.total_rial,o.wallet_rial,COALESCE(sm.code,''),o.shipping_pay_on_delivery,COALESCE((SELECT tracking_code FROM shipments WHERE order_id=o.id ORDER BY created_at DESC LIMIT 1),''),o.created_at,o.address_snapshot,COALESCE(pay.status::text,''),CASE WHEN o.status='pending_payment' AND pay.status='initiated' THEN COALESCE(pay.provider_response->>'payment_url','') ELSE '' END,EXISTS(SELECT 1 FROM order_items oi JOIN order_item_fulfillments f ON f.order_item_id=oi.id WHERE oi.order_id=o.id) FROM orders o LEFT JOIN shipping_methods sm ON sm.id=o.shipping_method_id LEFT JOIN LATERAL(SELECT status,provider_response FROM payments WHERE order_id=o.id ORDER BY (status='succeeded') DESC,(status='pending') DESC,created_at DESC LIMIT 1)pay ON true WHERE o.id=$1 AND o.user_id=$2`, id, userID).Scan(&o.ID, &o.Number, &o.Status, &o.SubtotalRial, &o.ShippingRial, &o.DiscountRial, &o.TotalRial, &o.WalletRial, &o.ShippingMethod, &o.ShippingPayOnDelivery, &o.TrackingCode, &o.CreatedAt, &snapshot, &o.PaymentStatus, &o.PaymentURL, &o.HasFulfillments)
	if errors.Is(err, pgx.ErrNoRows) {
		return o, ErrNotFound
	}
	if err != nil {
		return o, err
	}
	if o.Status == "shipped" || o.Status == "delivered" || o.Status == "refunded" || o.Status == "partially_refunded" {
		o.StockTrace, err = stocktrace.Lines(ctx, s.DB, id)
		if err != nil {
			return o, err
		}
	}
	var address Address
	if json.Unmarshal(snapshot, &address) == nil {
		o.Address = &address
	}
	rows, err := s.DB.Query(ctx, `SELECT id::text,COALESCE(variant_id::text,''),product_name,COALESCE(variant_title,''),sku,unit_price_rial,quantity,line_total_rial FROM order_items WHERE order_id=$1 ORDER BY id`, o.ID)
	if err != nil {
		return o, err
	}
	defer rows.Close()
	o.Items = []OrderItem{}
	for rows.Next() {
		var item OrderItem
		if err = rows.Scan(&item.ID, &item.VariantID, &item.ProductName, &item.VariantTitle, &item.SKU, &item.UnitPriceRial, &item.Quantity, &item.LineTotalRial); err != nil {
			return o, err
		}
		o.Items = append(o.Items, item)
	}
	return o, rows.Err()
}

func settleOrder(ctx context.Context, tx pgx.Tx, orderID, paymentID string) error {
	rows, err := tx.Query(ctx, `SELECT variant_id::text,quantity,id::text FROM inventory_reservations WHERE status='active' AND order_item_id IN(SELECT id FROM order_items WHERE order_id=$1)ORDER BY variant_id FOR UPDATE`, orderID)
	if err != nil {
		return err
	}
	type sale struct {
		variant, reservation string
		qty                  int
	}
	sales := []sale{}
	for rows.Next() {
		var x sale
		if err = rows.Scan(&x.variant, &x.qty, &x.reservation); err != nil {
			rows.Close()
			return err
		}
		sales = append(sales, x)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return err
	}
	if len(sales) == 0 {
		return ErrConflict
	}
	for _, x := range sales {
		tag, e := tx.Exec(ctx, `UPDATE inventory SET on_hand=on_hand-$2,reserved=reserved-$2,updated_at=now()WHERE variant_id=$1 AND on_hand>=$2 AND reserved>=$2`, x.variant, x.qty)
		if e != nil || tag.RowsAffected() != 1 {
			return ErrOutOfStock
		}
		_, _ = tx.Exec(ctx, `UPDATE inventory_reservations SET status='committed',updated_at=now()WHERE id=$1`, x.reservation)
		_, _ = tx.Exec(ctx, `INSERT INTO inventory_movements(variant_id,delta,reason)VALUES($1,$2,'sale')`, x.variant, -x.qty)
	}
	reason := "zero_total"
	if paymentID != "" {
		reason = "payment_verified"
		if _, err = tx.Exec(ctx, `UPDATE payments SET status='succeeded',verified_at=now(),provider_response=COALESCE(provider_response,'{}'::jsonb)||jsonb_build_object('verified',true),updated_at=now() WHERE id=$1`, paymentID); err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, `UPDATE payments SET status='cancelled',updated_at=now() WHERE order_id=$1 AND id<>$2 AND status='initiated'`, orderID, paymentID); err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, `INSERT INTO payment_events(payment_id,event_type,payload)VALUES($1,'succeeded',jsonb_build_object('verified',true))`, paymentID); err != nil {
			return err
		}
	}
	if _, err = tx.Exec(ctx, `UPDATE orders SET status='paid',updated_at=now() WHERE id=$1 AND status='pending_payment'`, orderID); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO order_status_history(order_id,from_status,to_status,reason)VALUES($1,'pending_payment','paid',$2)`, orderID, reason); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `SELECT complete_fulfilled_order($1)`, orderID)
	return err
}
