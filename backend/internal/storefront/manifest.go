package storefront

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/jackc/pgx/v5"
	"regexp"
	"strings"
)

type Manifest struct {
	ID              string       `json:"id"`
	Version         string       `json:"version"`
	Label           string       `json:"label"`
	ContractVersion int          `json:"contract_version"`
	Inherits        string       `json:"inherits,omitempty"`
	Sections        []Definition `json:"sections"`
}
type Queryer interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

var versionPattern = regexp.MustCompile(`^[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}$`)

func ThemeVersion(value string) string {
	if value == "" {
		return "1.0.0"
	}
	return value
}
func Builtin(id string) Manifest {
	return Manifest{ID: id, Version: "1.0.0", Label: map[string]string{"reference": "مرجع", "classic": "کلاسیک"}[id], ContractVersion: 1, Sections: Definitions()}
}
func (m Manifest) Definitions() []Definition {
	if m.Inherits == "commerce:v1" {
		return append(Definitions(), m.Sections...)
	}
	return m.Sections
}
func (m Manifest) Validate() error {
	if !ValidKey(m.ID) || !versionPattern.MatchString(m.Version) || strings.TrimSpace(m.Label) == "" || len([]rune(m.Label)) > 120 || m.ContractVersion != 1 || (m.Inherits != "" && m.Inherits != "commerce:v1") || len(m.Sections) > 50 || m.ID == "reference" || m.ID == "classic" {
		return fmt.Errorf("invalid theme manifest")
	}
	used := map[string]bool{}
	if m.Inherits != "" {
		for _, d := range Definitions() {
			used[d.Type] = true
		}
	}
	for _, d := range m.Sections {
		if d.BlockImages && !d.Blocks || !ValidKey(d.Type) || used[d.Type] || strings.TrimSpace(d.Label) == "" || len(d.Fields) > 30 || (d.Data != "" && d.Data != "products") {
			return fmt.Errorf("invalid section definition")
		}
		used[d.Type] = true
		fields := map[string]bool{}
		for _, kind := range d.Kinds {
			if !ValidKind(kind) {
				return fmt.Errorf("invalid page kind")
			}
		}
		for _, f := range d.Fields {
			if !ValidKey(f.Key) || fields[f.Key] || strings.TrimSpace(f.Label) == "" || !contains([]string{"text", "textarea", "url", "image", "number", "select", "checkbox", "list"}, f.Type) || len(f.Options) > 40 || f.Min != nil && f.Max != nil && *f.Min > *f.Max {
				return fmt.Errorf("invalid field")
			}
			if err := validateListDefinition(f); err != nil {
				return err
			}
			fields[f.Key] = true
			if f.Type == "select" && len(f.Options) == 0 {
				return fmt.Errorf("select needs options")
			}
		}
	}
	if len(m.Definitions()) == 0 {
		return fmt.Errorf("theme needs sections")
	}
	return nil
}
func LoadManifest(ctx context.Context, q Queryer, id, version string) (Manifest, error) {
	version = ThemeVersion(version)
	if (id == "reference" || id == "classic") && version == "1.0.0" {
		return Builtin(id), nil
	}
	var raw []byte
	var m Manifest
	e := q.QueryRow(ctx, `SELECT manifest FROM storefront_themes WHERE id=$1 AND version=$2`, id, version).Scan(&raw)
	if e != nil {
		return m, e
	}
	e = json.Unmarshal(raw, &m)
	return m, e
}
func ValidateDocument(ctx context.Context, q Queryer, d Document, kind string) error {
	m, e := LoadManifest(ctx, q, d.Theme, d.ThemeVersion)
	if e != nil {
		return e
	}
	return d.ValidateWith(kind, m.Definitions())
}

// Content features that need the worker's updated media migration behavior.
func (m Manifest) NeedsListWorker() bool {
	for _, definition := range m.Definitions() {
		for _, field := range definition.Fields {
			if field.Type == "list" {
				return true
			}
		}
	}
	return false
}
