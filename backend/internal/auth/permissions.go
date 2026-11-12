package auth

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// PermissionService resolves authorization from the database on every
// privileged request. JWT role labels are intentionally not trusted for RBAC.
type PermissionService struct {
	db *pgxpool.Pool
}

func NewPermissionService(db *pgxpool.Pool) *PermissionService {
	return &PermissionService{db: db}
}

func (s *PermissionService) HasAny(ctx context.Context, userID string, permissions ...string) (bool, error) {
	if len(permissions) == 0 {
		return false, nil
	}

	var allowed bool
	err := s.db.QueryRow(ctx, `
		SELECT u.is_active AND EXISTS (
			SELECT 1
			FROM user_roles ur
			JOIN role_permissions rp ON rp.role_id = ur.role_id
			JOIN permissions p ON p.id = rp.permission_id
			WHERE ur.user_id = u.id AND p.code = ANY($2::text[])
		)
		FROM users u
		WHERE u.id = $1
	`, userID, permissions).Scan(&allowed)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return allowed, err
}
