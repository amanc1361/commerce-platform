// Package mediamaintenance manages only generated local media, conservatively
// retaining any file referenced anywhere in the public database schema.
package mediamaintenance

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var publicKey = regexp.MustCompile(`^[0-9]{4}/[0-9]{2}/[a-f0-9]{32}\.(png|jpg|jpeg|gif|webp)$`)
var privateKey = regexp.MustCompile(`^\.private-products/[a-f0-9]{32}$`)

const retention = 30 * 24 * time.Hour

type Service struct {
	DB   *pgxpool.Pool
	Root string
}
type Candidate struct {
	Key  string `json:"key"`
	Size int64  `json:"size"`
}

func valid(key string) bool { return publicKey.MatchString(key) || privateKey.MatchString(key) }
func (s *Service) paths(key string) (string, string, error) {
	if !valid(key) {
		return "", "", errors.New("only generated media keys are accepted")
	}
	root, err := filepath.Abs(s.Root)
	if err != nil {
		return "", "", err
	}
	// Neither the media tree nor any parent of a target may be a symlink.
	for _, base := range []string{root, filepath.Join(root, ".quarantine")} {
		current := string(filepath.Separator)
		for _, part := range strings.Split(strings.TrimPrefix(base, string(filepath.Separator)), string(filepath.Separator)) {
			current = filepath.Join(current, part)
			info, e := os.Lstat(current)
			if e == nil && info.Mode()&os.ModeSymlink != 0 {
				return "", "", errors.New("symlink in media root")
			}
			if e != nil && !os.IsNotExist(e) {
				return "", "", e
			}
		}
	}
	for _, base := range []string{root, filepath.Join(root, ".quarantine")} {
		current := base
		for _, part := range strings.Split(key, "/") {
			current = filepath.Join(current, part)
			info, e := os.Lstat(current)
			if e == nil && !info.Mode().IsRegular() && !info.IsDir() {
				return "", "", errors.New("special file in media path")
			}
			if e != nil && !os.IsNotExist(e) {
				return "", "", e
			}
		}
	}
	return filepath.Join(root, filepath.FromSlash(key)), filepath.Join(root, ".quarantine", filepath.FromSlash(key)), nil
}

// Lock reference tables in a stable order. Ignore the library index itself and
// this tool's metadata, but include private drafts, imports, revisions and audits.
func referenceTables(ctx context.Context, tx pgx.Tx, lock bool) ([]string, error) {
	rows, err := tx.Query(ctx, `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname NOT IN ('media_quarantine','editorial_media_library') ORDER BY c.relname`)
	if err != nil {
		return nil, err
	}
	var names []string
	for rows.Next() {
		var name string
		if err = rows.Scan(&name); err != nil {
			rows.Close()
			return nil, err
		}
		names = append(names, pgx.Identifier{"public", name}.Sanitize())
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if lock && len(names) > 0 {
		_, err = tx.Exec(ctx, "LOCK TABLE "+strings.Join(names, ",")+" IN SHARE MODE")
	}
	return names, err
}
func referenced(ctx context.Context, tx pgx.Tx, tables []string, key string) (bool, error) {
	search := strings.TrimSuffix(filepath.Base(key), filepath.Ext(key))
	for _, table := range tables {
		var found bool
		// JSON serialization includes nested values and embedded serialized JSON.
		err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM "+table+" t WHERE strpos(replace(to_jsonb(t)::text,chr(92)||'/', '/'),$1)>0)", search).Scan(&found)
		if err != nil || found {
			return found, err
		}
	}
	return false, nil
}
func (s *Service) Report(ctx context.Context) ([]Candidate, error) {
	tx, err := s.DB.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	tables, err := referenceTables(ctx, tx, false)
	if err != nil {
		return nil, err
	}
	items := []Candidate{}
	err = filepath.WalkDir(s.Root, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() {
			if entry.Name() == ".quarantine" {
				return filepath.SkipDir
			}
			return nil
		}
		key, e := filepath.Rel(s.Root, path)
		if e != nil {
			return e
		}
		key = filepath.ToSlash(key)
		if !valid(key) {
			return nil
		}
		info, e := entry.Info()
		if e != nil {
			return e
		}
		if !info.Mode().IsRegular() || time.Since(info.ModTime()) < retention {
			return nil
		}
		used, e := referenced(ctx, tx, tables, key)
		if e != nil {
			return e
		}
		if !used {
			items = append(items, Candidate{Key: key, Size: info.Size()})
		}
		return nil
	})
	return items, err
}
func (s *Service) Change(ctx context.Context, action, key string) error {
	source, quarantine, err := s.paths(key)
	if err != nil {
		return err
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, `SET LOCAL lock_timeout='5s'`); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(77031059)`); err != nil {
		return err
	}
	if action == "restore" {
		if _, e := os.Lstat(source); !os.IsNotExist(e) {
			return errors.New("restore target already exists or is inaccessible")
		}
		if err = os.MkdirAll(filepath.Dir(source), 0750); err != nil {
			return err
		}
		if err = os.Rename(quarantine, source); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE media_quarantine SET restored_at=now(),purged_at=NULL WHERE key=$1`, key)
		if err == nil && !strings.HasPrefix(key, ".private-products/") {
			_, err = tx.Exec(ctx, `INSERT INTO editorial_media_library(url) SELECT COALESCE(NULLIF((SELECT url FROM media_quarantine WHERE key=$1),''),'/media/'||$1) ON CONFLICT DO NOTHING`, key)
		}
		// Restoring the file is safe even if metadata commit is uncertain.
		if err != nil {
			return err
		}
		return tx.Commit(ctx)
	}
	if action != "quarantine" && action != "purge" {
		return errors.New("invalid media operation")
	}
	tables, err := referenceTables(ctx, tx, true)
	if err != nil {
		return err
	}
	used, err := referenced(ctx, tx, tables, key)
	if err != nil {
		return err
	}
	if used {
		return errors.New("file is still referenced; operation refused")
	}
	if action == "quarantine" {
		info, e := os.Lstat(source)
		if e != nil {
			return e
		}
		if !info.Mode().IsRegular() || time.Since(info.ModTime()) < retention {
			return errors.New("file must be a regular file older than 30 days")
		}
		if _, e = os.Lstat(quarantine); !os.IsNotExist(e) {
			return errors.New("quarantine target already exists or is inaccessible")
		}
		if err = os.MkdirAll(filepath.Dir(quarantine), 0700); err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, `INSERT INTO media_quarantine(key,url) VALUES($1,COALESCE((SELECT url FROM editorial_media_library WHERE strpos(url,$1)>0 LIMIT 1),'')) ON CONFLICT(key) DO UPDATE SET url=EXCLUDED.url,quarantined_at=now(),restored_at=NULL,purged_at=NULL`, key); err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, `DELETE FROM editorial_media_library WHERE strpos(url,$1)>0`, key); err != nil {
			return err
		}
		if err = os.Rename(source, quarantine); err != nil {
			return err
		}
		if err = tx.Commit(ctx); err != nil {
			_ = os.Rename(quarantine, source)
			return err
		}
		return nil
	}
	var eligible bool
	if err = tx.QueryRow(ctx, `SELECT quarantined_at<now()-interval '30 days' AND restored_at IS NULL AND purged_at IS NULL FROM media_quarantine WHERE key=$1 FOR UPDATE`, key).Scan(&eligible); err != nil {
		return err
	}
	if !eligible {
		return errors.New("purge requires 30 days in quarantine")
	}
	// Keep bytes until the database decision is durably recorded.
	if _, err = tx.Exec(ctx, `UPDATE media_quarantine SET purged_at=now() WHERE key=$1`, key); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	if err = os.Remove(quarantine); err != nil && !os.IsNotExist(err) {
		return fmt.Errorf("metadata recorded; remove quarantined bytes after checking permissions: %w", err)
	}
	return nil
}
