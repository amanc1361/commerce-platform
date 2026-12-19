package main

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"commerce-platform/backend/internal/storefront"
)

type previewTemplate struct {
	ID    string `json:"id"`
	Kind  string `json:"kind"`
	Key   string `json:"key"`
	Scope string `json:"scope"`
}
type previewSelection struct {
	Scope     []string          `json:"scope"`
	Templates []previewTemplate `json:"templates"`
}

func sameScope(a, b []string) bool {
	if len(a) != len(b) || len(a) == 0 {
		return false
	}
	seen := map[string]bool{}
	for _, key := range a {
		if seen[key] {
			return false
		}
		seen[key] = true
	}
	for _, key := range b {
		if !seen[key] {
			return false
		}
		delete(seen, key)
	}
	return len(seen) == 0
}

var pageClient = &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

// Read the entire bounded HTML response: a streamed Next.js error can arrive
// after its HTTP 200 headers. This is a server-render check, not browser proof.
func checkPage(target string) error {
	return checkPageWithAssets(target, map[string]bool{})
}
func checkPageWithAssets(target string, checked map[string]bool) error {
	const limit = 8 << 20
	for attempt := 0; attempt < 3; attempt++ {
		parsed, err := url.Parse(target)
		if err != nil {
			return errors.New("نشانی بررسی صفحه معتبر نیست")
		}
		query := parsed.Query()
		query.Set("_commerce_health", fmt.Sprint(time.Now().UnixNano()))
		parsed.RawQuery = query.Encode()
		request, err := http.NewRequestWithContext(ctx, http.MethodGet, parsed.String(), nil)
		if err != nil {
			return err
		}
		request.Header.Set("Cache-Control", "no-cache, no-store")
		request.Header.Set("Pragma", "no-cache")
		res, err := pageClient.Do(request)
		if err == nil {
			body, readErr := io.ReadAll(io.LimitReader(res.Body, limit+1))
			res.Body.Close()
			complete := bytes.Contains(bytes.ToLower(body), []byte("</html>"))
			failed := bytes.Contains(body, []byte(`id="__next_error__"`)) || bytes.Contains(body, []byte(`:E{"digest":`)) || bytes.Contains(body, []byte(`:E{\"digest\":`))
			if readErr == nil && len(body) <= limit && res.StatusCode == http.StatusOK && strings.Contains(strings.ToLower(res.Header.Get("Content-Type")), "text/html") && complete && !failed {
				return checkPageAssets(parsed, body, checked)
			}
		}
		if attempt < 2 {
			time.Sleep(time.Second)
		}
	}
	parsed, _ := url.Parse(target)
	path := "/"
	if parsed != nil {
		path = parsed.EscapedPath()
	}
	return fmt.Errorf("پاسخ کامل و سالم HTML برای صفحهٔ %s دریافت نشد", path)
}

func pagePath(capabilities map[string]string, kind, resource string) (string, error) {
	defaults := map[string]string{"home": "/", "catalog": "/shop", "product": "/product/[slug]", "category": "/category/[slug]", "page": "/pages/[slug]"}
	path := capabilities[kind]
	if path == "" {
		path = defaults[kind]
	}
	path = strings.ReplaceAll(path, "[slug]", url.PathEscape(resource))
	if !strings.HasPrefix(path, "/") || strings.HasPrefix(path, "//") || strings.ContainsAny(path, "[]?#\\\r\n") {
		return "", errors.New("مسیر بررسی صفحهٔ قالب معتبر نیست")
	}
	return path, nil
}

func checkStorePages(base string, capabilities map[string]string, definitions []storefront.PageDefinition, scope []string) error {
	paths := map[string]bool{}
	add := func(kind, resource string) error {
		path, err := pagePath(capabilities, kind, resource)
		if err == nil {
			paths[path] = true
		}
		return err
	}
	if err := add("home", ""); err != nil {
		return err
	}
	if err := add("catalog", ""); err != nil {
		return err
	}
	// Each published template gets a real public resource when one exists.
	// Resolving the assignment/rule here also covers non-default product layouts.
	rows, err := db.Query(ctx, `SELECT t.kind,t.key,COALESCE(sample.slug,'')
 FROM storefront_templates t
 LEFT JOIN LATERAL (
   SELECT p.slug FROM products p WHERE t.kind='product' AND p.state='active' AND storefront_template_for('product',p.slug)=t.id
   UNION ALL
   SELECT c.slug FROM categories c WHERE t.kind='category' AND c.is_active AND storefront_template_for('category',c.slug)=t.id
   ORDER BY slug LIMIT 1
 ) sample ON true
 WHERE t.published_release_id IS NOT NULL AND (t.kind='page' OR (t.kind='home' AND t.key='default') OR sample.slug IS NOT NULL)
 ORDER BY t.kind,t.key`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var kind, key, resource string
		if err = rows.Scan(&kind, &key, &resource); err != nil {
			rows.Close()
			return err
		}
		if kind == "page" {
			resource = key
		}
		if err = add(kind, resource); err != nil {
			rows.Close()
			return err
		}
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return err
	}
	// A selected new content page is visible in the candidate before SQL publish.
	for _, page := range definitions {
		if page.Kind == "page" && contains(scope, "page:"+page.Key) {
			if err = add("page", page.Key); err != nil {
				return err
			}
		}
	}
	ordered := make([]string, 0, len(paths))
	for path := range paths {
		ordered = append(ordered, path)
	}
	sort.Strings(ordered)
	checked := map[string]bool{}
	for _, path := range ordered {
		if err = checkPageWithAssets(strings.TrimRight(base, "/")+path, checked); err != nil {
			return err
		}
	}
	return nil
}

// operation stays queued across the SQL commit. A restart resumes these checks
// instead of reporting success or restoring files behind committed documents.
func finishTransition(j job) error {
	dir := filepath.Join(".store", "theme-"+j.id)
	capabilities := j.pkg.Capabilities
	var checkErr error
	if j.action == "activate" {
		_, checkErr = verify(os.Getenv("PUBLIC_URL"), j)
	} else {
		var before backup
		if err := read(filepath.Join(dir, "before"), &before); err != nil {
			return errRecovery
		}
		image, err := runningImage()
		checkErr = err
		if err == nil && image != before.ImageID {
			checkErr = errors.New("ایمیج قبلی پس از بازگشت شناسایی نشد")
		}
		capabilities = nil
		if before.Previous != "" {
			var previous descriptor
			if err = db.QueryRow(ctx, "SELECT package FROM storefront_theme_imports WHERE id=$1", before.Previous).Scan(&previous); err != nil {
				return errRecovery
			}
			capabilities = previous.Capabilities
		}
	}
	if checkErr == nil {
		checkErr = checkStorePages(os.Getenv("PUBLIC_URL"), capabilities, nil, nil)
	}
	if checkErr != nil {
		message := "بررسی صفحات پس از ثبت محتوا موفق نبود؛ " + checkErr.Error()
		if len([]rune(message)) > 350 {
			message = string([]rune(message)[:350])
		}
		if j.action == "activate" {
			_, err := db.Exec(ctx, `WITH failed AS (
 UPDATE storefront_theme_imports SET operation='rollback',message=$2,updated_at=now()
 WHERE id=$1 AND state='active' AND operation='activate' RETURNING id,actor
 ) INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,metadata)
 SELECT actor,'theme.health_failed','storefront_theme_import',id,jsonb_build_object('reason',$2::text) FROM failed`, j.id, message+"؛ بازگشت امن در صف قرار گرفت.")
			if err == nil {
				return nil
			}
		} else {
			_, _ = db.Exec(ctx, "UPDATE storefront_theme_imports SET message=$2,updated_at=now() WHERE id=$1 AND operation='rollback'", j.id, message+"؛ بررسی بازگشت دوباره انجام می‌شود.")
		}
		return errRecovery
	}
	if err := os.Remove(filepath.Join(dir, j.action+"-pending")); err != nil && !errors.Is(err, os.ErrNotExist) {
		return errRecovery
	}
	if j.action == "rollback" {
		_ = os.Remove(filepath.Join(dir, "activate-pending"))
	}
	_, err := db.Exec(ctx, `WITH completed AS (
 UPDATE storefront_theme_imports SET operation='',message='',updated_at=now() WHERE id=$1 AND operation=$2 RETURNING id,actor
 ) INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,metadata)
 SELECT actor,'theme.' || $2::text || '.verified','storefront_theme_import',id,'{}'::jsonb FROM completed`, j.id, j.action)
	if err != nil {
		return errRecovery
	}
	_, _ = run("rm", "-f", candidate(j))
	return nil
}
