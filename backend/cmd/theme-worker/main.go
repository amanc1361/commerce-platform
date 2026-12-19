// theme-worker runs on the deployment host with the store directory as its cwd.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"time"

	"commerce-platform/backend/internal/storefront"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type descriptor struct {
	Pages                   []storefront.PageDefinition `json:"page_definitions"`
	Image, Digest, Platform string
	Capabilities            map[string]string
}
type job struct {
	id, action, actor string
	pkg               descriptor
	manifest          storefront.Manifest
	scope             []string
}
type runtimeManifest struct {
	Features         []string `json:"features"`
	Capabilities     map[string]string
	Manifest         storefront.Manifest
	Sections, Themes []string
	Pages            []storefront.PageDefinition
	Versions         map[string]string
}
type backup struct {
	Files    map[string]*string
	Pages    []page
	Previous string
	ImageID  string
	Others   map[string]string
}
type page struct {
	ID, Old, New string
	Created      bool
	Draft        json.RawMessage
	AfterDraft   json.RawMessage
	Revision     int64
}

var files = []string{"compose.storefront.yaml", "store.lock.env", ".store/active"}
var ctx = context.Background()
var db *pgxpool.Pool
var httpClient = &http.Client{Timeout: 3 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

var run = func(args ...string) (string, error) {
	c, cancel := context.WithTimeout(ctx, 8*time.Minute)
	defer cancel()
	b, e := exec.CommandContext(c, "docker", args...).Output()
	if e != nil {
		return "", errors.New("فرمان Docker انجام نشد: " + args[0])
	}
	return strings.TrimSpace(string(b)), nil
}

func compose(args ...string) (string, error) {
	base := "compose.yaml"
	if _, e := os.Stat(".store/shared"); e == nil {
		base = "compose.shared.yaml"
	}
	opt := []string{"compose", "--env-file", "store.env", "--env-file", ".env.db", "--env-file", "store.lock.env", "-f", base}
	for _, f := range []string{"compose.storefront.yaml", "compose.local.yaml"} {
		if _, e := os.Stat(f); e == nil {
			opt = append(opt, "-f", f)
		}
	}
	return run(append(opt, args...)...)
}
func allowed(j job) error {
	raw, e := os.ReadFile(".store/trusted-theme-images")
	if e != nil {
		return errors.New("فهرست ایمیج‌های مورد اعتماد نصب تنظیم نشده است.")
	}
	for _, s := range strings.Fields(string(raw)) {
		repository, _, _ := strings.Cut(j.pkg.Image, ":"+j.manifest.Version)
		if s == j.pkg.Image+"@"+j.pkg.Digest || s == "repository:"+repository {
			return nil
		}
	}
	return errors.New("digest این ایمیج در فهرست مورد اعتماد نصب نیست.")
}
func candidate(j job) string { return "commerce-preview-" + j.id }
func previewPort(j job) (string, error) {
	s, e := run("port", candidate(j), "3000/tcp")
	if e != nil {
		return "", e
	}
	port, ok := strings.CutPrefix(s, "127.0.0.1:")
	if !ok {
		return "", errors.New("پورت محلی پیش‌نمایش معتبر نیست.")
	}
	if _, e = strconv.ParseUint(port, 10, 16); e != nil {
		return "", e
	}
	return port, nil
}
func verify(base string, j job) (r runtimeManifest, e error) {
	for i := 0; i < 30; i++ {
		res, err := httpClient.Get(base + "/api/commerce/manifest")
		if err == nil {
			if res.StatusCode == 200 {
				err = json.NewDecoder(io.LimitReader(res.Body, 2<<20)).Decode(&r)
			} else {
				err = errors.New("status")
			}
			res.Body.Close()
			if err == nil {
				if !contains(r.Features, "scoped-preview-v1") {
					return r, errors.New("SDK قالب از پیش‌نمایش انتخاب صفحات پشتیبانی نمی‌کند؛ سورس قالب را ارتقا دهید.")
				}
				if len(j.pkg.Capabilities) > 0 && !maps.Equal(j.pkg.Capabilities, r.Capabilities) {
					return r, errors.New("صفحه‌های اعلام‌شده با سرویس قالب یکسان نیستند.")
				}
				a, _ := json.Marshal(r.Manifest)
				b, _ := json.Marshal(j.manifest)
				if !bytes.Equal(a, b) {
					return r, errors.New("شناسنامه سرویس و بسته متفاوت است.")
				}
				if !contains(r.Themes, j.manifest.ID) || r.Versions[j.manifest.ID] != j.manifest.Version {
					return r, errors.New("قالب و نسخهٔ بسته در سرویس نصب نشده است.")
				}
				if storefront.ValidatePages(j.pkg.Pages, j.manifest) != nil {
					return r, errors.New("تعریف صفحات بسته معتبر نیست.")
				}
				if len(j.pkg.Pages) > 0 {
					a, _ := json.Marshal(j.pkg.Pages)
					b, _ := json.Marshal(r.Pages)
					if !bytes.Equal(a, b) {
						return r, errors.New("تعریف صفحات سرویس و بسته متفاوت است.")
					}
				}
				for _, d := range j.manifest.Definitions() {
					if !contains(r.Sections, d.Type) {
						return r, errors.New("بخش نصب نشده: " + d.Type)
					}
				}
				return r, nil
			}
		}
		time.Sleep(time.Second)
	}
	return r, errors.New("سرویس قالب آماده پاسخ نیست.")
}

// Only versions declared for installed themes may keep an unselected page.
func (r runtimeManifest) installedVersions() map[string]string {
	versions := make(map[string]string)
	for _, id := range r.Themes {
		if v := r.Versions[id]; v != "" {
			versions[id] = v
		}
	}
	return versions
}
func contains(xs []string, x string) bool {
	for _, v := range xs {
		if v == x {
			return true
		}
	}
	return false
}
func prepare(j job) error {
	origin, err := url.Parse(os.Getenv("PUBLIC_URL"))
	if err != nil {
		return errors.New("نشانی فروشگاه معتبر نیست.")
	}
	if origin.Hostname() != "localhost" && origin.Hostname() != "127.0.0.1" && os.Getenv("THEME_PREVIEW_ORIGIN") == "" {
		return errors.New("نشانی پیش‌نمایش سرور تنظیم نشده است؛ THEME_PREVIEW_ORIGIN را در worker تنظیم کنید.")
	}
	if e := allowed(j); e != nil {
		return e
	}
	ref := j.pkg.Image + "@" + j.pkg.Digest
	if _, e := run("pull", "--platform", "linux/amd64", ref); e != nil {
		return e
	}
	arch, e := run("image", "inspect", "--format", "{{.Os}}/{{.Architecture}}", ref)
	if e != nil || arch != "linux/amd64" {
		return errors.New("معماری ایمیج سازگار نیست.")
	}
	front, e := compose("ps", "-q", "storefront")
	if e != nil || front == "" {
		return errors.New("سرویس storefront در نصب پیدا نشد.")
	}
	network, e := run("inspect", "--format", "{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}", front)
	if e != nil || len(strings.Fields(network)) != 1 {
		return errors.New("شبکه یکتای فروشگاه پیدا نشد.")
	}
	run("rm", "-f", candidate(j))
	images := newImageTransfer("")
	images.source = front
	selection := previewSelection{Scope: j.scope, Templates: []previewTemplate{}}
	rows, e := db.Query(ctx, "SELECT id::text,kind,key FROM storefront_templates ORDER BY id")
	if e != nil {
		return e
	}
	for rows.Next() {
		var p previewTemplate
		if e = rows.Scan(&p.ID, &p.Kind, &p.Key); e != nil {
			rows.Close()
			return e
		}
		p.Scope = storefront.PageScope(j.pkg.Pages, p.ID, p.Kind, p.Key)
		selection.Templates = append(selection.Templates, p)
	}
	rows.Close()
	if e = rows.Err(); e != nil {
		return e
	}
	selectionDir := filepath.Join(".store", "theme-"+j.id)
	if e = os.MkdirAll(selectionDir, 0700); e != nil {
		return e
	}
	selectionFile, e := filepath.Abs(filepath.Join(selectionDir, "candidate-selection.json"))
	if e != nil {
		return e
	}
	if e = save(selectionFile, selection); e != nil {
		return e
	}
	if e = os.Chmod(selectionFile, 0644); e != nil {
		return e
	}
	args := []string{"run", "-d", "--name", candidate(j), "--network", network, "--restart", "unless-stopped", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--memory", "768m", "--pids-limit", "128", "-p", "127.0.0.1::3000", "-e", "INTERNAL_API_URL=http://backend:8080/api/v1", "-e", "COMMERCE_API_ORIGIN=http://backend:8080", "-e", "PUBLIC_URL=" + os.Getenv("PUBLIC_URL"), "-e", "ADMIN_ORIGIN=" + os.Getenv("ADMIN_ORIGIN"), "-e", "STOREFRONT_THEME=" + j.manifest.ID, "-e", "STOREFRONT_THEME_VERSION=" + j.manifest.Version, "-e", "COMMERCE_CANDIDATE=1"}
	args = append(args, "--mount", "type=bind,source="+selectionFile+",target=/app/commerce-candidate-selection.json,readonly", "-e", "COMMERCE_CANDIDATE_SELECTION_FILE=/app/commerce-candidate-selection.json")
	if len(j.pkg.Pages) > 0 {
		definitions := append([]storefront.PageDefinition(nil), j.pkg.Pages...)
		for i, p := range definitions {
			scope := p.Kind
			if p.Kind == "page" {
				scope = "page:" + p.Key
			}
			if !contains(j.scope, scope) {
				continue
			}
			var raw []byte
			err := db.QueryRow(ctx, `SELECT r.document FROM storefront_templates t JOIN storefront_releases r ON r.id=t.published_release_id WHERE t.kind=$1 AND t.key=$2`, p.Kind, p.Key).Scan(&raw)
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
			if err == nil {
				var old storefront.Document
				if err = json.Unmarshal(raw, &old); err != nil {
					return err
				}
				if err = images.document(db, &old, true); err != nil {
					return err
				}
				definitions[i].Document, err = storefront.MigratePage(old, p, j.manifest)
				if err != nil {
					return err
				}
			}
		}
		dir := filepath.Join(".store", "theme-"+j.id)
		if err = os.MkdirAll(dir, 0700); err != nil {
			return err
		}
		file, err := filepath.Abs(filepath.Join(dir, "candidate-pages.json"))
		if err != nil {
			return err
		}
		if err = save(file, definitions); err != nil {
			return err
		}
		// Only already published content and theme defaults enter this preview file.
		if err = os.Chmod(file, 0644); err != nil {
			return err
		}
		args = append(args, "--mount", "type=bind,source="+file+",target=/app/commerce-candidate-pages.json,readonly", "-e", "COMMERCE_CANDIDATE_PAGE_FILE=/app/commerce-candidate-pages.json")
	}
	_, e = run(append(args, ref)...)

	if e != nil {
		return e
	}
	if e = images.verifyDeferred(candidate(j)); e != nil {
		return e
	}
	port, e := previewPort(j)
	if e != nil {
		return e
	}
	url := "http://127.0.0.1:" + port
	runtime, e := verify(url, j)
	if e != nil {
		return e
	}
	// Retain the verified inventory even when a page check fails, so the next
	// review can identify old themes that must be included in the selection.
	if _, e = db.Exec(ctx, "UPDATE storefront_theme_imports SET preview_versions=$2 WHERE id=$1", j.id, runtime.installedVersions()); e != nil {
		return e
	}
	tx, e := db.Begin(ctx)
	if e != nil {
		return e
	}
	defer tx.Rollback(ctx)
	var same bool
	e = tx.QueryRow(ctx, `INSERT INTO storefront_themes(id,version,manifest,actor_id) VALUES($1,$2,$3,$4) ON CONFLICT(id,version) DO UPDATE SET manifest=storefront_themes.manifest RETURNING manifest=$3::jsonb`, j.manifest.ID, j.manifest.Version, j.manifest, j.actor).Scan(&same)
	if e != nil {
		return e
	}
	if !same {
		return errors.New("نسخه شناسنامه قبلاً با تعریف دیگری ثبت شده است.")
	}
	if e = tx.Commit(ctx); e != nil {
		return e
	}
	if e = checkStorePages(url, j.pkg.Capabilities, j.pkg.Pages, j.scope); e != nil {
		return e
	}
	if prefix := os.Getenv("THEME_PREVIEW_ORIGIN"); prefix != "" {
		url = strings.ReplaceAll(prefix, "{port}", port)
	}
	_, e = db.Exec(ctx, "UPDATE storefront_theme_imports SET state='ready',operation='',preview_url=$2,message='',preview_versions=$3 WHERE id=$1", j.id, url, runtime.installedVersions())
	if e != nil {
		return e
	}
	return nil
}
func runningImage() (string, error) {
	cid, e := compose("ps", "-q", "storefront")
	if e != nil || cid == "" {
		return "", errors.New("سرویس فعال فروشگاه پیدا نشد.")
	}
	return run("inspect", "--format", "{{.Image}}", cid)
}
func snapshot() (map[string]*string, error) {
	m := map[string]*string{}
	for _, f := range files {
		b, e := os.ReadFile(f)
		if errors.Is(e, os.ErrNotExist) {
			m[f] = nil
			continue
		}
		if e != nil {
			return nil, e
		}
		s := string(b)
		m[f] = &s
	}
	return m, nil
}
func atomic(path string, b []byte) error {
	f, e := os.CreateTemp(filepath.Dir(path), ".theme-")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	if _, e = f.Write(b); e == nil {
		e = f.Sync()
	}
	if closeErr := f.Close(); e == nil {
		e = closeErr
	}
	if e != nil {
		return e
	}
	return os.Rename(f.Name(), path)
}
func restore(m map[string]*string) error {
	for _, f := range files {
		s, ok := m[f]
		if !ok {
			return errors.New("تصویر قبلی تنظیمات ناقص است.")
		}
		if s == nil {
			e := os.Remove(f)
			if e != nil && !errors.Is(e, os.ErrNotExist) {
				return e
			}
		} else if e := atomic(f, []byte(*s)); e != nil {
			return e
		}
	}
	_, e := compose("up", "-d", "--no-deps", "--wait", "--wait-timeout", "90", "storefront")
	return e
}
func deployed(m map[string]*string, j job) (map[string]*string, error) {
	result := map[string]*string{}
	for k, v := range m {
		result[k] = v
	}
	ref := j.pkg.Image + "@" + j.pkg.Digest
	for _, f := range []string{"store.lock.env", ".store/active"} {
		if m[f] == nil {
			return nil, errors.New("فایل قفل استقرار پیدا نشد.")
		}
		re := regexp.MustCompile("(?m)^STOREFRONT_IMAGE=.*$")
		if !re.MatchString(*m[f]) {
			return nil, errors.New("قفل ایمیج فروشگاه ناقص است.")
		}
		s := re.ReplaceAllString(*m[f], "STOREFRONT_IMAGE="+ref)
		result[f] = &s
	}
	// The installer writes JSON in this YAML-compatible override. Preserve other keys.
	cfg := map[string]any{"services": map[string]any{"storefront": map[string]any{}}}
	if s := m[files[0]]; s != nil {
		if json.Unmarshal([]byte(*s), &cfg) != nil {
			return nil, errors.New("قالب compose.storefront.yaml این نصب پشتیبانی نمی‌شود.")
		}
	}
	services, _ := cfg["services"].(map[string]any)
	front, _ := services["storefront"].(map[string]any)
	if front == nil {
		return nil, errors.New("تنظیمات storefront نامعتبر است.")
	}
	env, ok := front["environment"].(map[string]any)
	if !ok && front["environment"] != nil {
		return nil, errors.New("ساختار environment پشتیبانی نمی‌شود.")
	}
	if env == nil {
		env = map[string]any{}
		front["environment"] = env
	}
	env["STOREFRONT_THEME"] = j.manifest.ID
	env["STOREFRONT_THEME_VERSION"] = j.manifest.Version
	// Preview mode and its document file are candidate-only.
	env["COMMERCE_CANDIDATE"] = "0"
	delete(env, "COMMERCE_CANDIDATE_PAGE_FILE")
	delete(env, "COMMERCE_CANDIDATE_SELECTION_FILE")
	front["image"] = ref
	b, e := json.MarshalIndent(cfg, "", "  ")
	s := string(b) + "\n"
	result[files[0]] = &s
	return result, e
}
func save(path string, v any) error {
	b, e := json.Marshal(v)
	if e != nil {
		return e
	}
	return atomic(path, b)
}
func read(path string, v any) error {
	b, e := os.ReadFile(path)
	if e != nil {
		return e
	}
	return json.Unmarshal(b, v)
}
func switchTheme(j job) error {
	dir := ".store/theme-" + j.id
	if e := os.MkdirAll(dir, 0700); e != nil {
		return errRecovery
	}
	journal := dir + "/" + j.action + "-pending"
	// SQL may have committed just before a worker restart. Resume the public
	// page checks without restoring files behind already committed documents.
	var state string
	if e := db.QueryRow(ctx, "SELECT state FROM storefront_theme_imports WHERE id=$1", j.id).Scan(&state); e != nil {
		return errRecovery
	}
	if (j.action == "activate" && state == "active") || (j.action == "rollback" && state == "reverted") {
		return finishTransition(j)
	}
	var prior map[string]*string
	// If the process stopped before its SQL commit, recover the service before retry.
	if e := read(journal, &prior); e == nil {
		if e = restore(prior); e != nil {
			return errRecovery
		}
		if e = os.Remove(journal); e != nil {
			return e
		}
	} else if !errors.Is(e, os.ErrNotExist) {
		return e
	}
	prior, e := snapshot()
	if e != nil {
		return e
	}
	tx, e := db.Begin(ctx)
	if e != nil {
		return e
	}
	defer tx.Rollback(ctx)
	if _, e = tx.Exec(ctx, "LOCK TABLE storefront_templates IN SHARE ROW EXCLUSIVE MODE"); e != nil {
		return e
	}
	var b backup
	var target map[string]*string
	if j.action == "activate" {
		if e = allowed(j); e != nil {
			return e
		}
		var preview previewSelection
		if e = read(dir+"/candidate-selection.json", &preview); e != nil || !sameScope(preview.Scope, j.scope) {
			return errors.New("انتخاب صفحات با پیش‌نمایش یکسان نیست؛ آماده‌سازی را تکرار کنید.")
		}
		port, e := previewPort(j)
		if e != nil {
			return e
		}
		runtime, e := verify("http://127.0.0.1:"+port, j)
		if e != nil {
			return e
		}
		e = tx.QueryRow(ctx, "SELECT COALESCE((SELECT id::text FROM storefront_theme_imports WHERE state='active'),'')").Scan(&b.Previous)
		if e != nil {
			return e
		}
		created := map[string]bool{}
		for _, definition := range j.pkg.Pages {
			scope := definition.Kind
			if definition.Kind == "page" {
				scope = "page:" + definition.Key
			}
			if !contains(j.scope, scope) {
				continue
			}
			var id string
			err := tx.QueryRow(ctx, `INSERT INTO storefront_templates(kind,key,name,draft) VALUES($1,$2,$3,$4) ON CONFLICT(kind,key) DO NOTHING RETURNING id::text`, definition.Kind, definition.Key, definition.Name, definition.Document).Scan(&id)
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
			if err == nil {
				created[id] = true
			}
		}
		rows, e := tx.Query(ctx, `SELECT t.id::text,t.kind,t.key,t.draft,t.revision,r.id::text,r.document FROM storefront_templates t LEFT JOIN storefront_releases r ON r.id=t.published_release_id ORDER BY t.id`)
		if e != nil {
			return e
		}
		type record struct {
			id, kind, key string
			draft         json.RawMessage
			rev           int64
			release       *string
			doc           []byte
		}
		var records []record
		for rows.Next() {
			var p record
			if e = rows.Scan(&p.id, &p.kind, &p.key, &p.draft, &p.rev, &p.release, &p.doc); e != nil {
				rows.Close()
				return e
			}
			records = append(records, p)
		}
		rows.Close()
		if rows.Err() != nil {
			return rows.Err()
		}
		b.Others = make(map[string]string)
		installed := runtime.installedVersions()
		images := newImageTransfer(candidate(j))
		for _, p := range records {
			selected := contains(j.scope, storefront.PageScope(j.pkg.Pages, p.id, p.kind, p.key))
			var nextDraft, nextPublished map[string]any
			for i, raw := range [][]byte{p.draft, p.doc} {
				if len(raw) == 0 {
					continue
				}
				var d storefront.Document
				if e = json.Unmarshal(raw, &d); e != nil {
					return e
				}
				if !created[p.id] {
					if e = images.document(tx, &d, selected); e != nil {
						return e
					}
				}
				if !selected {
					if installed[d.Theme] != storefront.ThemeVersion(d.ThemeVersion) {
						return fmt.Errorf("قالب %s برای صفحه %s نصب نشده است", d.Theme, p.key)
					}
					continue
				}
				if target := storefront.FindPage(j.pkg.Pages, p.kind, p.key); target != nil {
					if created[p.id] {
						d = target.Document
					} else {
						d, e = storefront.MigratePage(d, *target, j.manifest)
						if e != nil {
							return fmt.Errorf("%s/%s: %w", p.kind, p.key, e)
						}
					}
				} else {
					d.Theme = j.manifest.ID
					d.ThemeVersion = j.manifest.Version
				}
				if e = d.ValidateWith(p.kind, j.manifest.Definitions()); e != nil {
					return fmt.Errorf("بخش ناسازگار در %s/%s: %s", p.kind, p.key, e)
				}
				encoded, _ := json.Marshal(d)
				var obj map[string]any
				if e = json.Unmarshal(encoded, &obj); e != nil {
					return e
				}

				if i == 0 {
					nextDraft = obj
				} else {
					nextPublished = obj
				}
			}
			if !selected {
				if p.release != nil {
					b.Others[p.id] = *p.release
				}
				continue
			}
			if p.release == nil {
				// An unpublished page without a package default has no public document.
				if definition := storefront.FindPage(j.pkg.Pages, p.kind, p.key); definition != nil {
					encoded, _ := json.Marshal(definition.Document)
					nextPublished = nil
					if e = json.Unmarshal(encoded, &nextPublished); e != nil {
						return e
					}
				}
			}
			if target := storefront.FindPage(j.pkg.Pages, p.kind, p.key); target != nil {
				var previewed []storefront.PageDefinition
				if e = read(dir+"/candidate-pages.json", &previewed); e != nil {
					return errors.New("پیش‌نمایش صفحات آماده نیست؛ بسته را دوباره آماده کنید.")
				}
				before := storefront.FindPage(previewed, p.kind, p.key)
				if before == nil {
					return errors.New("صفحه در پیش‌نمایش وجود ندارد.")
				}
				a, _ := json.Marshal(before.Document)
				var expected map[string]any
				_ = json.Unmarshal(a, &expected)
				a, _ = json.Marshal(expected)
				z, _ := json.Marshal(nextPublished)
				if !bytes.Equal(a, z) {
					return errors.New("محتوای منتشرشده پس از پیش‌نمایش تغییر کرده است؛ بسته را دوباره آماده کنید.")
				}
			}
			afterDraft, e := json.Marshal(nextDraft)
			if e != nil {
				return e
			}
			pg := page{AfterDraft: afterDraft, ID: p.id, Created: created[p.id], Draft: p.draft, Revision: p.rev + 2}
			if p.release != nil {
				pg.Old = *p.release
			}
			if nextPublished != nil {
				e = tx.QueryRow(ctx, `INSERT INTO storefront_releases(template_id,draft_revision,document,actor_id) VALUES($1,$2,$3,$4) RETURNING id`, p.id, p.rev+1, nextPublished, j.actor).Scan(&pg.New)
				if e != nil {
					return e
				}
			} else {
				pg.Revision = p.rev + 1
			}
			_, e = tx.Exec(ctx, `UPDATE storefront_templates SET draft=$2,revision=$3,published_release_id=NULLIF($4,'')::uuid,updated_at=now() WHERE id=$1`, p.id, nextDraft, pg.Revision, pg.New)
			if e != nil {
				return e
			}
			b.Pages = append(b.Pages, pg)
		}
		if len(b.Pages) != len(j.scope) {
			return errors.New("دامنه پیش‌فرض انتخاب‌شده معتبر نیست.")
		}
		b.ImageID, e = runningImage()
		if e != nil {
			return e
		}
		configured, e := compose("config", "--images", "storefront")
		if e != nil {
			return e
		}
		expected, e := run("image", "inspect", "--format", "{{.Id}}", configured)
		if e != nil || expected != b.ImageID {
			return errors.New("ایمیج فعال با تنظیمات فعلی نصب همخوان نیست؛ بازگشت قابل تضمین نیست.")
		}
		b.Files = prior
		if e = save(dir+"/before", b); e != nil {
			return e
		}
		target, e = deployed(prior, j)
		if e != nil {
			return e
		}
		if e = save(dir+"/after", target); e != nil {
			return e
		}
		if b.Previous != "" {
			if _, e = tx.Exec(ctx, "UPDATE storefront_theme_imports SET state='superseded',operation='' WHERE id=$1", b.Previous); e != nil {
				return e
			}
		}
	} else {
		if e = read(dir+"/before", &b); e != nil {
			return e
		}
		var after map[string]*string
		if e = read(dir+"/after", &after); e != nil {
			return e
		}
		a, _ := json.Marshal(after)
		z, _ := json.Marshal(prior)
		if !bytes.Equal(a, z) {
			return errors.New("تنظیمات استقرار پس از فعال‌سازی تغییر کرده است.")
		}
		var current map[string]string
		var ids []string
		for _, p := range b.Pages {
			ids = append(ids, p.ID)
		}
		if e = tx.QueryRow(ctx, "SELECT COALESCE(jsonb_object_agg(id::text,published_release_id::text),'{}') FROM storefront_templates WHERE published_release_id IS NOT NULL AND NOT(id::text=ANY($1))", ids).Scan(&current); e != nil {
			return e
		}
		if !maps.Equal(current, b.Others) {
			return errors.New("انتشار سایر صفحات تغییر کرده است؛ سازگاری نسخه قبلی باید بررسی شود.")
		}
		for _, pg := range b.Pages {
			if pg.Created {
				tag, err := tx.Exec(ctx, `UPDATE storefront_templates SET published_release_id=NULL WHERE id=$1 AND published_release_id=$2 AND draft=$3::jsonb`, pg.ID, pg.New, pg.AfterDraft)
				if err != nil {
					return err
				}
				if tag.RowsAffected() != 1 {
					return errors.New("صفحه جدید پس از فعال‌سازی تغییر کرده است؛ بازگشت متوقف شد.")
				}
				if _, err = tx.Exec(ctx, "DELETE FROM storefront_releases WHERE template_id=$1", pg.ID); err != nil {
					return err
				}
				if _, err = tx.Exec(ctx, "DELETE FROM storefront_templates WHERE id=$1", pg.ID); err != nil {
					return err
				}
				continue
			}
			tag, e := tx.Exec(ctx, `UPDATE storefront_templates SET draft=$2,revision=revision+1,published_release_id=NULLIF($3,'')::uuid,updated_at=now() WHERE id=$1 AND published_release_id IS NOT DISTINCT FROM NULLIF($4,'')::uuid AND draft=$5::jsonb`, pg.ID, pg.Draft, pg.Old, pg.New, pg.AfterDraft)
			if e != nil {
				return e
			}
			if tag.RowsAffected() != 1 {
				return errors.New("صفحه پس از فعال‌سازی ویرایش شده است؛ بازگشت متوقف شد.")
			}
		}
		target = b.Files
		if b.Previous != "" {
			if _, e = tx.Exec(ctx, "UPDATE storefront_theme_imports SET state='active' WHERE id=$1", b.Previous); e != nil {
				return e
			}
		}
	}
	state = "active"
	if j.action == "rollback" {
		state = "reverted"
	}
	if _, e = tx.Exec(ctx, "UPDATE storefront_theme_imports SET state=$2,message='در حال بررسی صفحات پس از ثبت محتوا',updated_at=now() WHERE id=$1", j.id, state); e != nil {
		return e
	}
	if _, e = tx.Exec(ctx, `INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,metadata) VALUES($1,$2,'storefront_theme_import',$3,jsonb_build_object('scope',$4::text[]))`, j.actor, "theme."+j.action, j.id, j.scope); e != nil {
		return e
	}
	if e = save(journal, prior); e != nil {
		return e
	}
	if e = restore(target); e == nil && j.action == "activate" {
		_, e = verify(os.Getenv("PUBLIC_URL"), j)
	} else if e == nil {
		var imageID string
		imageID, e = runningImage()
		if e == nil && imageID != b.ImageID {
			e = errors.New("ایمیج قبلی پس از بازگشت شناسایی نشد.")
		}
	}
	if e != nil {
		if recoverErr := restore(prior); recoverErr != nil {
			return errRecovery
		}
		if os.Remove(journal) != nil {
			return errRecovery
		}
		return e
	}
	if e = tx.Commit(ctx); e != nil {
		return errRecovery
	}
	return finishTransition(j)
}

var errRecovery = errors.New("نیاز به ادامه بازیابی")

func tick() error {
	f, e := os.OpenFile(".store/install.lock", os.O_CREATE|os.O_RDWR, 0600)
	if e != nil {
		return e
	}
	defer f.Close()
	if e = syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); e != nil {
		return nil
	}
	conn, e := db.Acquire(ctx)
	if e != nil {
		return e
	}
	defer conn.Release()
	var locked bool
	if e = conn.QueryRow(ctx, "SELECT pg_try_advisory_lock(77031051)").Scan(&locked); e != nil || !locked {
		return e
	}
	defer conn.Exec(ctx, "SELECT pg_advisory_unlock(77031051)")
	var j job
	e = db.QueryRow(ctx, `SELECT id::text,operation,actor::text,package,manifest,scope FROM storefront_theme_imports WHERE operation<>'' ORDER BY CASE WHEN state IN ('active','reverted') THEN 0 ELSE 1 END,updated_at,id LIMIT 1`).Scan(&j.id, &j.action, &j.actor, &j.pkg, &j.manifest, &j.scope)
	if errors.Is(e, pgx.ErrNoRows) {
		return nil
	}
	if e != nil {
		return e
	}
	if j.action == "prepare" {
		if _, e = db.Exec(ctx, "UPDATE storefront_theme_imports SET state='preparing' WHERE id=$1", j.id); e != nil {
			return e
		}
		e = prepare(j)
	} else {
		e = switchTheme(j)
	}
	if e == nil {
		return nil
	}
	if errors.Is(e, errRecovery) {
		return e
	}
	msg := e.Error()
	if len(msg) > 400 || !strings.ContainsAny(msg, "ابتپثجچحخدذرزژسشصضطظعغفقکگلمنوهی") {
		msg = "عملیات استقرار انجام نشد؛ تنظیمات نصب را بررسی کنید."
	}
	state := "failed"
	if j.action == "rollback" {
		state = "active"
	} else if j.action == "activate" {
		state = "ready"
	} else {
		run("rm", "-f", candidate(j))
	}
	_, e = db.Exec(ctx, "UPDATE storefront_theme_imports SET state=$2,operation='',message=$3 WHERE id=$1", j.id, state, msg)
	return e
}
func main() {
	if len(os.Args) == 2 && os.Args[1] == "save-image" {
		if err := saveImage(); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	for _, key := range []string{"DATABASE_URL", "PUBLIC_URL", "ADMIN_ORIGIN"} {
		if os.Getenv(key) == "" {
			panic("missing " + key)
		}
	}
	var e error
	db, e = pgxpool.New(ctx, os.Getenv("DATABASE_URL"))
	if e != nil {
		panic("invalid database configuration")
	}
	defer db.Close()
	// Heartbeats remain current during long image pulls and activation operations.
	go func() {
		for {
			c, cancel := context.WithTimeout(ctx, 5*time.Second)
			_, _ = db.Exec(c, `INSERT INTO storefront_theme_worker(singleton,version,heartbeat_at) VALUES(true,'0.5.0',now()) ON CONFLICT(singleton) DO UPDATE SET version=EXCLUDED.version,heartbeat_at=now()`)
			cancel()
			time.Sleep(10 * time.Second)
		}
	}()
	for {
		if e = tick(); e != nil {
			fmt.Fprintln(os.Stderr, "Theme worker could not complete its poll; retrying.")
		}
		time.Sleep(3 * time.Second)
	}
}
