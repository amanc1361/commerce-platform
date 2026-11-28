package auth

import (
	"context"
	"errors"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5/pgconn"
)

var ErrStaffPermission = errors.New("staff credentials require administrator access")
var ErrUsernameTaken = errors.New("username already exists")
var staffUsername = regexp.MustCompile("^[a-z0-9_.-]{3,64}$")

type StaffInput struct {
	FirstName string   `json:"first_name"`
	LastName  string   `json:"last_name"`
	Username  string   `json:"username"`
	Password  string   `json:"password"`
	Roles     []string `json:"roles"`
}

func (s *AccessService) SaveStaff(ctx context.Context, actor, id string, in StaffInput) (string, error) {
	in.Username = strings.ToLower(strings.TrimSpace(in.Username))
	in.FirstName = strings.TrimSpace(in.FirstName)
	in.LastName = strings.TrimSpace(in.LastName)
	if ((id == "" || in.Username != "" || in.Password != "") && !staffUsername.MatchString(in.Username)) || in.FirstName == "" || in.LastName == "" || len(in.FirstName) > 256 || len(in.LastName) > 256 ||
		(in.Password != "" || id == "") && (len(in.Password) < 10 || len(in.Password) > 72 || strings.ContainsRune(in.Password, 0)) {
		return "", ErrInvalidAccess
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	var allowed bool
	err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.id=$1 AND u.is_active AND r.code='administrator')`, actor).Scan(&allowed)
	if err != nil {
		return "", err
	}
	if !allowed {
		return "", ErrStaffPermission
	}
	if id == "" {
		roles := uniqueAccessValues(in.Roles)
		var count int
		err = tx.QueryRow(ctx, `SELECT count(*) FROM roles WHERE code=ANY($1::text[]) AND code<>'customer' AND EXISTS(SELECT 1 FROM role_permissions WHERE role_id=roles.id)`, roles).Scan(&count)
		if err != nil {
			return "", err
		}
		if count == 0 || count != len(roles) {
			return "", ErrInvalidAccess
		}
		err = tx.QueryRow(ctx, `INSERT INTO users(first_name,last_name,username,password_hash) VALUES($1,$2,$3,crypt($4,gen_salt('bf',12))) RETURNING id::text`, in.FirstName, in.LastName, in.Username, in.Password).Scan(&id)
		if err == nil {
			_, err = tx.Exec(ctx, `INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=ANY($2::text[])`, id, roles)
		}
	} else {
		err = tx.QueryRow(ctx, `UPDATE users SET first_name=$2,last_name=$3,username=COALESCE(NULLIF($4,''),username),password_hash=CASE WHEN $5='' THEN password_hash ELSE crypt($5,gen_salt('bf',12)) END,updated_at=now() WHERE id=$1 AND (phone IS NOT NULL OR password_hash IS NOT NULL) RETURNING id::text`, id, in.FirstName, in.LastName, in.Username, in.Password).Scan(&id)
		if err == nil && in.Password != "" {
			_, err = tx.Exec(ctx, `UPDATE user_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL`, id)
		}
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.ConstraintName == "users_username_key" {
		return "", ErrUsernameTaken
	}
	if err != nil {
		return "", err
	}
	return id, tx.Commit(ctx)
}
