package auth

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrInvalidAccess     = errors.New("invalid access configuration")
	ErrLastAdministrator = errors.New("last administrator cannot be disabled")
	ErrSelfLockout       = errors.New("administrator cannot remove own access")
	ErrProtectedRole     = errors.New("built-in role is protected")
	ErrRoleInUse         = errors.New("role is assigned to users")
	roleCodePattern      = regexp.MustCompile(`^[a-z][a-z0-9_]{2,31}$`)
)

type AccessService struct{ db *pgxpool.Pool }

func NewAccessService(db *pgxpool.Pool) *AccessService { return &AccessService{db: db} }

type AdminUser struct {
	ID        string    `json:"id"`
	Username  string    `json:"username"`
	Phone     string    `json:"phone"`
	FirstName string    `json:"first_name"`
	LastName  string    `json:"last_name"`
	Email     string    `json:"email"`
	IsActive  bool      `json:"is_active"`
	Roles     []string  `json:"roles"`
	Orders    int64     `json:"orders"`
	CreatedAt time.Time `json:"created_at"`
}

type AdminUserPage struct {
	Items []AdminUser `json:"items"`
	Total int64       `json:"total"`
}

type Permission struct {
	ID   string `json:"id"`
	Code string `json:"code"`
}

type Role struct {
	ID          string   `json:"id"`
	Code        string   `json:"code"`
	Title       string   `json:"title"`
	Permissions []string `json:"permissions"`
}

type AccessOverview struct {
	Roles       []Role       `json:"roles"`
	Permissions []Permission `json:"permissions"`
}

type UserAccessInput struct {
	IsActive bool
	Roles    []string
}

type RoleInput struct {
	Code        string
	Title       string
	Permissions []string
}

func (s *AccessService) Users(ctx context.Context, query string, limit, offset int) (AdminUserPage, error) {
	query = strings.TrimSpace(query)
	pattern := "%" + query + "%"
	var page AdminUserPage
	if err := s.db.QueryRow(ctx, `SELECT count(*) FROM users u WHERE $1='' OR u.phone ILIKE $2 OR u.username ILIKE $2 OR concat_ws(' ',u.first_name,u.last_name) ILIKE $2 OR COALESCE(u.email,'') ILIKE $2`, query, pattern).Scan(&page.Total); err != nil {
		return page, err
	}
	rows, err := s.db.Query(ctx, `SELECT u.id::text,COALESCE(u.phone,''),COALESCE(u.username,''),COALESCE(u.first_name,''),COALESCE(u.last_name,''),COALESCE(u.email,''),u.is_active,COALESCE(array_agg(DISTINCT r.code ORDER BY r.code) FILTER(WHERE r.code IS NOT NULL),'{}'::text[]),count(DISTINCT o.id),u.created_at FROM users u LEFT JOIN user_roles ur ON ur.user_id=u.id LEFT JOIN roles r ON r.id=ur.role_id LEFT JOIN orders o ON o.user_id=u.id WHERE $1='' OR u.phone ILIKE $2 OR u.username ILIKE $2 OR concat_ws(' ',u.first_name,u.last_name) ILIKE $2 OR COALESCE(u.email,'') ILIKE $2 GROUP BY u.id ORDER BY u.created_at DESC,u.id LIMIT $3 OFFSET $4`, query, pattern, limit, offset)
	if err != nil {
		return page, err
	}
	defer rows.Close()
	page.Items = []AdminUser{}
	for rows.Next() {
		var item AdminUser
		if err = rows.Scan(&item.ID, &item.Phone, &item.Username, &item.FirstName, &item.LastName, &item.Email, &item.IsActive, &item.Roles, &item.Orders, &item.CreatedAt); err != nil {
			return page, err
		}
		page.Items = append(page.Items, item)
	}
	return page, rows.Err()
}

func (s *AccessService) Overview(ctx context.Context) (AccessOverview, error) {
	out := AccessOverview{Roles: []Role{}, Permissions: []Permission{}}
	rows, err := s.db.Query(ctx, `SELECT id::text,code FROM permissions ORDER BY code`)
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var item Permission
		if err = rows.Scan(&item.ID, &item.Code); err != nil {
			rows.Close()
			return out, err
		}
		out.Permissions = append(out.Permissions, item)
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return out, err
	}
	rows.Close()
	rows, err = s.db.Query(ctx, `SELECT r.id::text,r.code,r.title,COALESCE(array_agg(p.code ORDER BY p.code) FILTER(WHERE p.code IS NOT NULL),'{}'::text[]) FROM roles r LEFT JOIN role_permissions rp ON rp.role_id=r.id LEFT JOIN permissions p ON p.id=rp.permission_id GROUP BY r.id ORDER BY CASE r.code WHEN 'administrator' THEN 1 WHEN 'catalog_manager' THEN 2 WHEN 'order_manager' THEN 3 WHEN 'customer' THEN 4 ELSE 5 END,r.title`)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var item Role
		if err = rows.Scan(&item.ID, &item.Code, &item.Title, &item.Permissions); err != nil {
			return out, err
		}
		out.Roles = append(out.Roles, item)
	}
	return out, rows.Err()
}

func (s *AccessService) SetUserAccess(ctx context.Context, actorID, userID string, in UserAccessInput) error {
	roles := uniqueAccessValues(in.Roles)
	if !containsAccessValue(roles, "customer") {
		roles = append(roles, "customer")
	}
	if actorID == userID && (!in.IsActive || !containsAccessValue(roles, "administrator")) {
		return ErrSelfLockout
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var wasActive, wasAdmin bool
	if err = tx.QueryRow(ctx, `SELECT u.is_active,EXISTS(SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND r.code='administrator') FROM users u WHERE u.id=$1 FOR UPDATE`, userID).Scan(&wasActive, &wasAdmin); err != nil {
		return err
	}
	if wasActive && wasAdmin && (!in.IsActive || !containsAccessValue(roles, "administrator")) {
		var others int
		if err = tx.QueryRow(ctx, `SELECT count(*) FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.is_active AND r.code='administrator' AND u.id<>$1`, userID).Scan(&others); err != nil {
			return err
		}
		if others == 0 {
			return ErrLastAdministrator
		}
	}
	var valid int
	if err = tx.QueryRow(ctx, `SELECT count(*) FROM roles WHERE code=ANY($1::text[])`, roles).Scan(&valid); err != nil {
		return err
	}
	if valid != len(roles) {
		return ErrInvalidAccess
	}
	if _, err = tx.Exec(ctx, `UPDATE users SET is_active=$2,updated_at=now() WHERE id=$1`, userID, in.IsActive); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `DELETE FROM user_roles WHERE user_id=$1`, userID); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=ANY($2::text[])`, userID, roles); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `UPDATE user_sessions SET revoked_at=COALESCE(revoked_at,now()) WHERE user_id=$1`, userID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *AccessService) CreateRole(ctx context.Context, in RoleInput) (string, error) {
	in.Code = strings.TrimSpace(in.Code)
	in.Title = strings.TrimSpace(in.Title)
	if !roleCodePattern.MatchString(in.Code) || in.Title == "" {
		return "", ErrInvalidAccess
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	var id string
	if err = tx.QueryRow(ctx, `INSERT INTO roles(code,title) VALUES($1,$2) RETURNING id::text`, in.Code, in.Title).Scan(&id); err != nil {
		return "", err
	}
	if err = replaceRolePermissions(ctx, tx, id, in.Permissions); err != nil {
		return "", err
	}
	return id, tx.Commit(ctx)
}

func (s *AccessService) UpdateRole(ctx context.Context, id string, in RoleInput) error {
	in.Title = strings.TrimSpace(in.Title)
	if in.Title == "" {
		return ErrInvalidAccess
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var code string
	if err = tx.QueryRow(ctx, `SELECT code FROM roles WHERE id=$1 FOR UPDATE`, id).Scan(&code); err != nil {
		return err
	}
	if code == "administrator" {
		return ErrProtectedRole
	}
	if _, err = tx.Exec(ctx, `UPDATE roles SET title=$2 WHERE id=$1`, id, in.Title); err != nil {
		return err
	}
	if err = replaceRolePermissions(ctx, tx, id, in.Permissions); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *AccessService) DeleteRole(ctx context.Context, id string) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var code string
	if err = tx.QueryRow(ctx, `SELECT code FROM roles WHERE id=$1 FOR UPDATE`, id).Scan(&code); err != nil {
		return err
	}
	if isBuiltInRole(code) {
		return ErrProtectedRole
	}
	var assignments int
	if err = tx.QueryRow(ctx, `SELECT count(*) FROM user_roles WHERE role_id=$1`, id).Scan(&assignments); err != nil {
		return err
	}
	if assignments > 0 {
		return ErrRoleInUse
	}
	if _, err = tx.Exec(ctx, `DELETE FROM roles WHERE id=$1`, id); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func replaceRolePermissions(ctx context.Context, tx pgx.Tx, roleID string, permissions []string) error {
	permissions = uniqueAccessValues(permissions)
	var valid int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM permissions WHERE code=ANY($1::text[])`, permissions).Scan(&valid); err != nil {
		return err
	}
	if valid != len(permissions) {
		return ErrInvalidAccess
	}
	if _, err := tx.Exec(ctx, `DELETE FROM role_permissions WHERE role_id=$1`, roleID); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `INSERT INTO role_permissions(role_id,permission_id) SELECT $1,id FROM permissions WHERE code=ANY($2::text[])`, roleID, permissions)
	return err
}

func uniqueAccessValues(values []string) []string {
	seen := map[string]bool{}
	result := make([]string, 0, len(values))
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value != "" && !seen[value] {
			seen[value] = true
			result = append(result, value)
		}
	}
	return result
}

func containsAccessValue(values []string, target string) bool {
	for _, value := range values {
		if value == target {
			return true
		}
	}
	return false
}

func isBuiltInRole(code string) bool {
	return code == "customer" || code == "administrator" || code == "catalog_manager" || code == "order_manager"
}
