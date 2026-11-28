package httpapi

import (
	"context"
	"net/http"
	"strings"
	"time"

	"commerce-platform/backend/internal/auth"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type heroCategory struct {
	ID          string `json:"id"`
	Slug        string `json:"slug"`
	Name        string `json:"name"`
	Description string `json:"description"`
	ImageURL    string `json:"image_url"`
	Count       int    `json:"count"`
}

type heroSlide struct {
	ID string `json:"id"`
	Title string `json:"title"`
	Eyebrow string `json:"eyebrow"`
	Description string `json:"description"`
	DesktopImageURL string `json:"desktop_image_url"`
	MobileImageURL string `json:"mobile_image_url"`
	ImageAlt string `json:"image_alt"`
	CTALabel string `json:"cta_label"`
	CTAHref string `json:"cta_href"`
	IsActive bool `json:"is_active"`
	Position int `json:"position"`
	StartsAt *time.Time `json:"starts_at"`
	EndsAt *time.Time `json:"ends_at"`
	CategoryIDs []string `json:"category_ids"`
	Categories []heroCategory `json:"categories"`
}

const heroSlideSelect = `SELECT id::text,title,COALESCE(eyebrow,''),COALESCE(description,''),desktop_image_url,COALESCE(mobile_image_url,''),image_alt,COALESCE(cta_label,''),COALESCE(cta_href,''),is_active,position,starts_at,ends_at FROM hero_slides`

func scanHeroSlides(rows interface{ Next() bool; Scan(...any) error; Err() error }) ([]heroSlide,error) {
	items:=[]heroSlide{}
	for rows.Next(){var item heroSlide;if err:=rows.Scan(&item.ID,&item.Title,&item.Eyebrow,&item.Description,&item.DesktopImageURL,&item.MobileImageURL,&item.ImageAlt,&item.CTALabel,&item.CTAHref,&item.IsActive,&item.Position,&item.StartsAt,&item.EndsAt);err!=nil{return nil,err};item.CategoryIDs=[]string{};item.Categories=[]heroCategory{};items=append(items,item)}
	return items,rows.Err()
}

func (s *Server) attachHeroCategories(ctx context.Context,items []heroSlide) error {
	for index:=range items {
		rows,err:=s.db.Query(ctx,`SELECT c.id::text,c.slug,c.name,COALESCE(c.description,''),COALESCE(c.image_url,''),count(DISTINCT p.id) FILTER(WHERE p.state='active') FROM hero_slide_categories hc JOIN categories c ON c.id=hc.category_id LEFT JOIN products p ON p.primary_category_id=c.id OR EXISTS(SELECT 1 FROM product_categories pc WHERE pc.product_id=p.id AND pc.category_id=c.id) WHERE hc.hero_slide_id=$1 AND c.is_active GROUP BY c.id,hc.position ORDER BY hc.position,c.name`,items[index].ID)
		if err!=nil{return err}
		for rows.Next(){var category heroCategory;if err=rows.Scan(&category.ID,&category.Slug,&category.Name,&category.Description,&category.ImageURL,&category.Count);err!=nil{rows.Close();return err};items[index].CategoryIDs=append(items[index].CategoryIDs,category.ID);items[index].Categories=append(items[index].Categories,category)}
		err=rows.Err();rows.Close();if err!=nil{return err}
	}
	return nil
}

func (s *Server) attachDefaultHeroCategories(ctx context.Context,items []heroSlide) error {
	for index:=range items {
		if len(items[index].Categories)>0{continue}
		rows,err:=s.db.Query(ctx,`SELECT c.id::text,c.slug,c.name,COALESCE(c.description,''),COALESCE(c.image_url,''),count(DISTINCT p.id) FILTER(WHERE p.state='active') FROM categories c LEFT JOIN products p ON p.primary_category_id=c.id OR EXISTS(SELECT 1 FROM product_categories pc WHERE pc.product_id=p.id AND pc.category_id=c.id) WHERE c.is_active AND c.image_url IS NOT NULL GROUP BY c.id ORDER BY c.is_featured DESC,c.position,c.name LIMIT 6`)
		if err!=nil{return err}
		for rows.Next(){var category heroCategory;if err=rows.Scan(&category.ID,&category.Slug,&category.Name,&category.Description,&category.ImageURL,&category.Count);err!=nil{rows.Close();return err};items[index].Categories=append(items[index].Categories,category)}
		err=rows.Err();rows.Close();if err!=nil{return err}
	}
	return nil
}

func (s *Server) heroSlides(w http.ResponseWriter,r *http.Request){
	rows,err:=s.db.Query(r.Context(),heroSlideSelect+` WHERE is_active AND (starts_at IS NULL OR starts_at<=now()) AND (ends_at IS NULL OR ends_at>now()) ORDER BY position,id`);if err!=nil{problem(w,500,"internal_error","دریافت ویترین صفحه اصلی انجام نشد.");return};defer rows.Close()
	items,err:=scanHeroSlides(rows);if err==nil{err=s.attachHeroCategories(r.Context(),items)};if err==nil{err=s.attachDefaultHeroCategories(r.Context(),items)};if err!=nil{problem(w,500,"internal_error","دریافت دسته‌های ویترین انجام نشد.");return};write(w,200,map[string]any{"data":items})
}

func (s *Server) adminHeroSlides(w http.ResponseWriter,r *http.Request){
	rows,err:=s.db.Query(r.Context(),heroSlideSelect+` ORDER BY position,id`);if err!=nil{problem(w,500,"internal_error","دریافت ویترین انجام نشد.");return};defer rows.Close()
	items,err:=scanHeroSlides(rows);if err==nil{err=s.attachHeroCategories(r.Context(),items)};if err!=nil{problem(w,500,"internal_error","دریافت ویترین انجام نشد.");return};write(w,200,map[string]any{"data":items})
}

func validHeroSlide(item *heroSlide) bool {
	item.Title=strings.TrimSpace(item.Title);item.DesktopImageURL=strings.TrimSpace(item.DesktopImageURL);item.MobileImageURL=strings.TrimSpace(item.MobileImageURL);item.ImageAlt=strings.TrimSpace(item.ImageAlt);item.CTALabel=strings.TrimSpace(item.CTALabel);item.CTAHref=strings.TrimSpace(item.CTAHref)
	return item.Title!=""&&item.DesktopImageURL!=""&&item.ImageAlt!=""&&item.Position>=0&&len(item.CategoryIDs)>0&&len(item.CategoryIDs)<=8&&(item.CTAHref==""||strings.HasPrefix(item.CTAHref,"/"))&&((item.CTALabel=="")== (item.CTAHref==""))&&(item.StartsAt==nil||item.EndsAt==nil||item.StartsAt.Before(*item.EndsAt))
}

func saveHeroCategories(ctx context.Context,tx pgx.Tx,id string,categoryIDs []string) error {
	if _,err:=tx.Exec(ctx,`DELETE FROM hero_slide_categories WHERE hero_slide_id=$1`,id);err!=nil{return err}
	seen:=map[string]bool{}
	for position,categoryID:=range categoryIDs {
		categoryID=strings.TrimSpace(categoryID)
		if categoryID==""||seen[categoryID]{return pgx.ErrNoRows}
		seen[categoryID]=true
		tag,err:=tx.Exec(ctx,`INSERT INTO hero_slide_categories(hero_slide_id,category_id,position) SELECT $1,id,$3 FROM categories WHERE id=$2 AND is_active`,id,categoryID,position)
		if err!=nil{return err}
		if tag.RowsAffected()!=1{return pgx.ErrNoRows}
	}
	return nil
}

func (s *Server) adminSaveHeroSlide(w http.ResponseWriter,r *http.Request){
	var body heroSlide;if decodeJSON(w,r,&body)!=nil{return};if !validHeroSlide(&body){problem(w,422,"invalid_hero_slide","عنوان، تصویر، دسته‌های انتخابی و بازه نمایش را بررسی کنید.");return}
	tx,err:=s.db.Begin(r.Context());if err!=nil{problem(w,500,"internal_error","ذخیره ویترین انجام نشد.");return};defer tx.Rollback(r.Context())
	id:=chi.URLParam(r,"id");editing:=id!=""
	if editing {
		var locked string
		err = tx.QueryRow(r.Context(), "SELECT id::text FROM hero_slides WHERE id=$1 FOR UPDATE", id).Scan(&locked)
		if err == nil {
			_, err = tx.Exec(r.Context(), `
				INSERT INTO hero_editor_versions(slide_id,payload)
				SELECT s.id, (to_jsonb(s)-'created_at'-'updated_at')||jsonb_build_object('category_ids',COALESCE(
					(SELECT jsonb_agg(c.category_id ORDER BY c.position) FROM hero_slide_categories c WHERE c.hero_slide_id=s.id),'[]'::jsonb))
				FROM hero_slides s WHERE s.id=$1`, id)
		}
		if err != nil {
			problem(w,409,"conflict","ثبت نسخه قبلی ویترین انجام نشد.")
			return
		}
	}

	if id=="" {err=tx.QueryRow(r.Context(),`INSERT INTO hero_slides(title,eyebrow,description,desktop_image_url,mobile_image_url,image_alt,cta_label,cta_href,is_active,position,starts_at,ends_at) VALUES($1,NULLIF($2,''),NULLIF($3,''),$4,NULLIF($5,''),$6,NULLIF($7,''),NULLIF($8,''),$9,$10,$11,$12) RETURNING id::text`,body.Title,body.Eyebrow,body.Description,body.DesktopImageURL,body.MobileImageURL,body.ImageAlt,body.CTALabel,body.CTAHref,body.IsActive,body.Position,body.StartsAt,body.EndsAt).Scan(&id)} else {result,updateErr:=tx.Exec(r.Context(),`UPDATE hero_slides SET title=$2,eyebrow=NULLIF($3,''),description=NULLIF($4,''),desktop_image_url=$5,mobile_image_url=NULLIF($6,''),image_alt=$7,cta_label=NULLIF($8,''),cta_href=NULLIF($9,''),is_active=$10,position=$11,starts_at=$12,ends_at=$13,updated_at=now() WHERE id=$1`,id,body.Title,body.Eyebrow,body.Description,body.DesktopImageURL,body.MobileImageURL,body.ImageAlt,body.CTALabel,body.CTAHref,body.IsActive,body.Position,body.StartsAt,body.EndsAt);err=updateErr;if err==nil&&result.RowsAffected()!=1{err=pgx.ErrNoRows}}
	if err==nil{err=saveHeroCategories(r.Context(),tx,id,body.CategoryIDs)};if err==nil {
		key:=id
		if !editing { key="new" }
		if claims,ok:=r.Context().Value(authContextKey{}).(auth.Claims);ok {
			_,err=tx.Exec(r.Context(),`DELETE FROM hero_editor_drafts WHERE actor_id=$1 AND editor_key=$2`,claims.UserID,key)
		}
	}
	if err==nil{err=tx.Commit(r.Context())};if err!=nil{problem(w,409,"conflict","ذخیره ویترین و دسته‌های آن انجام نشد.");return};status:=http.StatusCreated;if editing{status=http.StatusOK};write(w,status,map[string]any{"data":map[string]string{"id":id}})
}

func (s *Server) adminDeleteHeroSlide(w http.ResponseWriter,r *http.Request){tag,err:=s.db.Exec(r.Context(),`DELETE FROM hero_slides WHERE id=$1`,chi.URLParam(r,"id"));if err!=nil||tag.RowsAffected()!=1{problem(w,404,"not_found","ویترین پیدا نشد.");return};w.WriteHeader(http.StatusNoContent)}
