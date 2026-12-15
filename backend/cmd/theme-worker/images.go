package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path"
	"regexp"
	"strconv"
	"strings"
	"time"

	"commerce-platform/backend/internal/storage"
	"commerce-platform/backend/internal/storefront"
)

// The backend container owns the media volume. This stdin-only command is
// invoked through Docker, never exposed as an HTTP upload endpoint.
func saveImage() error {
	root := os.Getenv("MEDIA_ROOT")
	if root == "" {
		root = "/data/media"
	}
	limit := int64(25 << 20)
	if raw := os.Getenv("MEDIA_MAX_BYTES"); raw != "" {
		n, e := strconv.ParseInt(raw, 10, 64)
		if e != nil || n <= 0 {
			return errors.New("invalid media limit")
		}
		limit = min(limit, n)
	}
	store, e := storage.NewLocal(root, "/media", limit)
	if e != nil {
		return e
	}
	target, e := store.PreserveThemeImage(ctx, os.Stdin)
	if e == nil {
		fmt.Println(target)
	}
	return e
}

var savedImage = regexp.MustCompile(`^/media/theme-images/[a-f0-9]{64}\.(png|webp|gif|jpg)$`)

func saveToBackend(data []byte) (string, error) {
	id, e := compose("ps", "-q", "backend")
	if e != nil || id == "" {
		return "", errors.New("سرویس رسانه پیدا نشد")
	}
	c, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(c, "docker", "exec", "-i", id, "/app/theme-worker", "save-image")
	cmd.Stdin = bytes.NewReader(data)
	output, e := cmd.Output()
	dest := strings.TrimSpace(string(output))
	if e != nil || !savedImage.MatchString(dest) {
		return "", errors.New("ذخیرهٔ تصویر قالب در رسانهٔ فروشگاه انجام نشد")
	}
	return dest, nil
}

// Read only regular public files. Pass the path as data, never as JS or a URL.
// Both the built-in storefront and independent Next kits are supported.
const readPublicImage = `
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const root=fs.realpathSync(fs.existsSync("storefront-runtime/server.js")?"storefront-runtime/public":"public");
const file=path.resolve(root,"."+process.argv[1]);
if(!file.startsWith(root+path.sep)||fs.realpathSync(file)!==file)process.exit(1);
const info=fs.statSync(file);
if(!info.isFile()||info.size===0||info.size>25*1024*1024)process.exit(1);
const data=fs.readFileSync(file);
process.stdout.write(process.argv[2]==="hash"?crypto.createHash("sha256").update(data).digest("hex"):data.toString("base64"));
`

type imageTransfer struct {
	source, candidate string
	stored            map[string]string
	deferred          []string
	checked           map[string]bool
	save              func([]byte) (string, error)
}

func newImageTransfer(candidate string) *imageTransfer {
	return &imageTransfer{candidate: candidate, stored: map[string]string{}, checked: map[string]bool{}, save: saveToBackend}
}

func (t *imageTransfer) preserve(value string, selected bool) (string, error) {
	if !strings.HasPrefix(value, "/") || strings.HasPrefix(value, "/media/") {
		return value, nil
	}
	u, e := url.Parse(value)
	if e != nil || u.Host != "" || path.Clean(u.Path) != u.Path || strings.ContainsAny(u.Path, "\\\x00") || strings.HasPrefix(u.Path, "/media/") {
		return "", errors.New("مسیر محلی نامعتبر است")
	}
	name := u.Path
	for _, part := range strings.Split(name, "/") {
		if strings.HasPrefix(part, ".") {
			return "", errors.New("مسیر پنهان مجاز نیست")
		}
	}
	if t.source == "" {
		t.source, e = compose("ps", "-q", "storefront")
		if e != nil || t.source == "" {
			return "", errors.New("قالب فعال پیدا نشد")
		}
	}
	ext := strings.ToLower(path.Ext(name))
	if !selected || !(ext == ".png" || ext == ".webp" || ext == ".jpg" || ext == ".jpeg" || ext == ".gif") {
		// Unselected pages keep their exact URL. SVG and other formats are never
		// imported into the shared media origin.
		if t.candidate == "" {
			t.deferred = append(t.deferred, value)
			return value, nil
		}
		if !t.checked[name] {
			before, err := run("exec", t.source, "node", "-e", readPublicImage, name, "hash")
			if err != nil || len(before) != 64 {
				return "", errors.New("تصویر محلی قبلی پیدا نشد")
			}
			after, err := run("exec", t.candidate, "node", "-e", readPublicImage, name, "hash")
			if err != nil || before != after {
				return "", errors.New("همان فایل تصویر را در قالب جدید هم قرار دهید")
			}
			t.checked[name] = true
		}
		return value, nil
	}
	if cached := t.stored[name]; cached != "" {
		return cached, nil
	}
	encoded, err := run("exec", t.source, "node", "-e", readPublicImage, name, "data")
	if err != nil {
		return "", errors.New("تصویر محلی قبلی قابل خواندن نیست")
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(data) == 0 || len(data) > 25<<20 {
		return "", errors.New("فایل تصویر نامعتبر است")
	}
	dest, err := t.save(data)
	if err != nil {
		return "", err
	}
	t.stored[name] = dest
	return dest, nil
}

func (t *imageTransfer) document(q storefront.Queryer, d *storefront.Document, selected bool) error {
	m, err := storefront.LoadManifest(ctx, q, d.Theme, d.ThemeVersion)
	if err != nil {
		return err
	}
	return t.transferSections(d, m, selected)
}

func (t *imageTransfer) transferSections(d *storefront.Document, m storefront.Manifest, selected bool) error {
	for _, section := range d.Sections {
		for _, def := range m.Definitions() {
			if def.Type != section.Type {
				continue
			}
			if def.BlockImages {
				for i, block := range section.Blocks {
					dest, e := t.preserve(block.Image, selected)
					if e != nil {
						return fmt.Errorf("تصویر اسلاید %s.%s منتقل نشد. %w", section.ID, block.ID, e)
					}
					section.Blocks[i].Image = dest
				}
			}
			for _, f := range def.Fields {
				value := section.Settings[f.Key]
				if f.Type == "list" && value != "" {
					var rows []map[string]string
					if err := json.Unmarshal([]byte(value), &rows); err != nil {
						return fmt.Errorf("فهرست %s.%s قابل خواندن نیست", section.ID, f.Key)
					}
					changed := false
					for index, row := range rows {
						for _, child := range f.ItemFields {
							if child.Type != "image" {
								continue
							}
							original := row[child.Key]
							if !strings.HasPrefix(original, "/") {
								continue
							}
							dest, err := t.preserve(original, selected)
							if err != nil {
								return fmt.Errorf("تصویر فهرست %s.%s ردیف %d منتقل نشد. %w", section.ID, f.Key, index+1, err)
							}
							if dest != original {
								row[child.Key] = dest
								changed = true
							}
						}
					}
					if changed {
						raw, err := json.Marshal(rows)
						if err != nil {
							return err
						}
						if len([]rune(string(raw))) > 12000 {
							return fmt.Errorf("فهرست %s.%s پس از انتقال تصاویر بیش از حد مجاز است", section.ID, f.Key)
						}
						section.Settings[f.Key] = string(raw)
					}
					continue
				}
				if f.Type != "image" || !strings.HasPrefix(value, "/") {
					continue
				}
				dest, e := t.preserve(value, selected)
				if e != nil {
					return fmt.Errorf("تصویر %s.%s (%s) منتقل نشد. %w", section.ID, f.Key, value, e)
				}
				section.Settings[f.Key] = dest
			}
		}
	}
	return nil
}

func (t *imageTransfer) verifyDeferred(candidate string) error {
	t.candidate = candidate
	for _, value := range t.deferred {
		if _, err := t.preserve(value, false); err != nil {
			return fmt.Errorf("تصویر %s بررسی نشد. %w", value, err)
		}
	}
	return nil
}
