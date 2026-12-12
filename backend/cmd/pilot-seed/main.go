// pilot-seed only initializes a disposable development database, never production.
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/jackc/pgx/v5/pgxpool"
	"log"
	"os"
	"strings"
)

func main() {
	if os.Getenv("APP_ENV") != "test" {
		log.Fatal("pilot-seed requires APP_ENV=test")
	}
	password := os.Getenv("PILOT_ADMIN_PASSWORD")
	if len(password) < 12 || len(password) > 72 {
		log.Fatal("PILOT_ADMIN_PASSWORD must contain 12-72 characters")
	}
	vertical := os.Getenv("PILOT_VERTICAL")
	if vertical == "" {
		vertical = "apparel"
	}
	if vertical != "apparel" && vertical != "home" {
		log.Fatal("PILOT_VERTICAL must be apparel or home")
	}
	ctx := context.Background()
	db, e := pgxpool.New(ctx, os.Getenv("DATABASE_URL"))
	if e != nil {
		log.Fatal(e)
	}
	defer db.Close()
	tx, e := db.Begin(ctx)
	if e != nil {
		log.Fatal(e)
	}
	defer tx.Rollback(ctx)
	run := func(sql string, args ...any) {
		if _, e := tx.Exec(ctx, sql, args...); e != nil {
			log.Fatal(e)
		}
	}
	one := func(sql string, args ...any) string {
		var id string
		if e := tx.QueryRow(ctx, sql, args...).Scan(&id); e != nil {
			log.Fatal(e)
		}
		return id
	}
	run(`CREATE TABLE IF NOT EXISTS platform_pilot_seed(vertical text PRIMARY KEY)`)
	var existing string
	e = tx.QueryRow(ctx, `SELECT vertical FROM platform_pilot_seed LIMIT 1`).Scan(&existing)
	if e == nil {
		if existing != vertical {
			log.Fatal("database already seeded for another pilot")
		}
		fmt.Println("pilot already initialized")
		return
	}
	var used bool
	if e = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM products) OR EXISTS(SELECT 1 FROM users)`).Scan(&used); e != nil {
		log.Fatal(e)
	}
	if used {
		log.Fatal("pilot-seed refuses a database that already has products or users")
	}
	user := one(`INSERT INTO users(username,password_hash,first_name) VALUES('pilot-admin',crypt($1,gen_salt('bf',12)),'مدیر پایلوت') RETURNING id::text`, password)
	run(`INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code='administrator'`, user)
	name, categoryName, categorySlug, theme := "پوشاک پایلوت", "پوشاک", "clothing", "classic"
	names := []string{"پیراهن نخی آستین بلند", "تیشرت پنبه‌ای روزمره", "شلوار کتان کلاسیک", "کت سبک بهاره"}
	attributeName, attributeCode, attributeValue := "جنس پارچه", "fabric", "پنبه"
	if vertical == "home" {
		name = "خانه پایلوت"
		categoryName = "لوازم خانه"
		categorySlug = "home"
		theme = "reference"
		names = []string{"چراغ رومیزی مطالعه", "آسیاب برقی خانگی", "کتری استیل", "جارو شارژی سبک"}
		attributeName = "جنس بدنه"
		attributeCode = "body-material"
		attributeValue = "فلز"
	}
	profile, _ := json.Marshal(map[string]any{"name": name, "seo_title": name, "seo_description": "فروشگاه آزمایشی مستقل برای بررسی هسته و قالب‌ها", "phone": "+982100000000", "address": "نشانی آزمایشی", "menu_links": []any{}})
	run(`INSERT INTO store_profile(singleton,profile) VALUES(true,$1) ON CONFLICT(singleton) DO UPDATE SET profile=EXCLUDED.profile`, profile)
	category := one(`INSERT INTO categories(slug,name,description) VALUES($1,$2,'مجموعه منتخب فروشگاه پایلوت') RETURNING id::text`, categorySlug, categoryName)
	attribute := one(`INSERT INTO attributes(code,name,data_type,is_filterable) VALUES($1,$2,'text',true) RETURNING id::text`, attributeCode, attributeName)
	run(`INSERT INTO category_attributes(category_id,attribute_id) VALUES($1,$2)`, category, attribute)
	for i, title := range names {
		slug := fmt.Sprintf("%s-product-%d", vertical, i+1)
		product := one(`INSERT INTO products(slug,name,primary_category_id,state,short_description,description) VALUES($1,$2,$3,'active','توضیح کوتاه محصول پایلوت','این توضیح از اطلاعات محصول می‌آید و در سمت سرور نمایش داده می‌شود.') RETURNING id::text`, slug, title, category)
		run(`INSERT INTO product_categories(product_id,category_id) VALUES($1,$2)`, product, category)
		run(`INSERT INTO product_attribute_values(product_id,attribute_id,text_value) VALUES($1,$2,$3)`, product, attribute, attributeValue)
		count := 1
		if vertical == "apparel" {
			count = 2
		}
		var axis, small, large string
		if count == 2 {
			axis = one(`INSERT INTO attributes(code,name,data_type,is_variant_axis) VALUES($1,'سایز','option',true) RETURNING id::text`, fmt.Sprintf("size-%d", i))
			small = one(`INSERT INTO attribute_options(attribute_id,label,value) VALUES($1,'M','m') RETURNING id::text`, axis)
			large = one(`INSERT INTO attribute_options(attribute_id,label,value) VALUES($1,'L','l') RETURNING id::text`, axis)
		}
		for j := 0; j < count; j++ {
			size := "پیش‌فرض"
			if count == 2 {
				size = []string{"M", "L"}[j]
			}
			variant := one(`INSERT INTO product_variants(product_id,sku,title) VALUES($1,$2,$3) RETURNING id::text`, product, fmt.Sprintf("%s-%d-%d", strings.ToUpper(vertical), i+1, j+1), size)
			run(`INSERT INTO variant_prices(variant_id,price_rial) VALUES($1,$2)`, variant, (i+1)*3500000+j*100000)
			run(`INSERT INTO inventory(variant_id,on_hand) VALUES($1,20)`, variant)
			if count == 2 {
				option := small
				if j == 1 {
					option = large
				}
				run(`INSERT INTO variant_attribute_values(variant_id,attribute_id,option_id) VALUES($1,$2,$3)`, variant, axis, option)
			}
		}
		mediaURL := strings.TrimRight(os.Getenv("PILOT_MEDIA_BASE_URL"), "/") + fmt.Sprintf("/pilot/%s-%d.svg", vertical, i+1)
		run(`INSERT INTO product_media(product_id,url,alt,is_primary) VALUES($1,$2,$3,true)`, product, mediaURL, title)
		run(`SELECT refresh_catalog_listing($1)`, product)
	}
	run(`UPDATE storefront_templates SET draft=jsonb_set(draft,'{theme}',to_jsonb($1::text))`, theme)
	run(`INSERT INTO storefront_releases(template_id,draft_revision,document,actor_id) SELECT id,revision,draft,$1 FROM storefront_templates`, user)
	run(`UPDATE storefront_templates t SET published_release_id=r.id FROM storefront_releases r WHERE r.template_id=t.id`)
	run(`INSERT INTO platform_pilot_seed(vertical) VALUES($1)`, vertical)
	if e = tx.Commit(ctx); e != nil {
		log.Fatal(e)
	}
	fmt.Printf("Initialized %s pilot. Admin username: pilot-admin\n", vertical)
}
