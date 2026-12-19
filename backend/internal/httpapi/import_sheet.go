package httpapi

import (
	"encoding/json"
	"net/http"
)

func (s *Server) sheetFields(w http.ResponseWriter, r *http.Request) {
	category := r.URL.Query().Get("category")
	if category != "" && !editorialUUID.MatchString(category) {
		problem(w, 422, "category", "دسته معتبر نیست.")
		return
	}
	var categories, fields json.RawMessage
	if err := s.db.QueryRow(r.Context(), `SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY name,id),'[]') FROM categories`).Scan(&categories); templateError(w, err) {
		return
	}
	if category == "" {
		fields = json.RawMessage("[]")
	} else {
		err := s.db.QueryRow(r.Context(), `SELECT COALESCE(jsonb_agg(jsonb_build_object('code',a.code,'name',a.name,'data_type',a.data_type,'options',(SELECT COALESCE(jsonb_agg(jsonb_build_object('label',o.label,'value',o.value) ORDER BY o.position,o.id),'[]') FROM attribute_options o WHERE o.attribute_id=a.id)) ORDER BY ca.position,a.id),'[]') FROM category_attributes ca JOIN attributes a ON a.id=ca.attribute_id WHERE ca.category_id=$1`, category).Scan(&fields)
		if templateError(w, err) {
			return
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	write(w, 200, map[string]any{"data": map[string]any{"categories": categories, "fields": fields}})
}

func (s *Server) sheetSnapshot(w http.ResponseWriter, r *http.Request) {
	var input struct {
		SKUs []string `json:"skus"`
	}
	if decodeJSON(w, r, &input) != nil {
		return
	}
	rows, err := s.imports.SheetSnapshots(r.Context(), input.SKUs)
	if err != nil {
		problem(w, 422, "invalid_sheet", err.Error())
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	write(w, 200, map[string]any{"data": rows})
}
