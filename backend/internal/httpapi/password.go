package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/redis/go-redis/v9"
)

var usernamePattern = regexp.MustCompile("^[a-z0-9_.-]{3,64}$")
var passwordLimit = redis.NewScript(`
  for i, key in ipairs(KEYS) do
    local count = redis.call('INCR', key)
    if count == 1 then redis.call('EXPIRE', key, ARGV[i*2]) end
    if count > tonumber(ARGV[i*2-1]) then return 0 end
  end
  return 1`)

func (s *Server) passwordLogin(w http.ResponseWriter, r *http.Request) {
	var input struct{ Username, Password string }
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&input) != nil {
		problem(w, 400, "invalid_request", "اطلاعات ورود معتبر نیست.")
		return
	}
	username := strings.ToLower(strings.TrimSpace(input.Username))
	if !usernamePattern.MatchString(username) || len(input.Password) == 0 || len(input.Password) > 72 || strings.ContainsRune(input.Password, 0) {
		problem(w, 401, "invalid_credentials", "نام کاربری یا رمز عبور اشتباه است.")
		return
	}
	allowed, err := passwordLimit.Run(r.Context(), s.redis, []string{"password:global", "password:user:" + username}, 120, 60, 10, 300).Int()
	if err != nil {
		problem(w, 503, "unavailable", "ورود موقتاً در دسترس نیست.")
		return
	}
	if allowed == 0 {
		problem(w, 429, "rate_limited", "کمی صبر کنید و دوباره تلاش کنید.")
		return
	}
	var userID, role string
	err = s.db.QueryRow(r.Context(), `SELECT u.id::text,r.code FROM users u
 JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
 WHERE u.username=$1 AND u.is_active AND r.code <> 'customer' AND EXISTS(SELECT 1 FROM role_permissions rp WHERE rp.role_id=r.id)
 AND u.password_hash=crypt($2,u.password_hash)
 ORDER BY CASE r.code WHEN 'administrator' THEN 1 WHEN 'catalog_manager' THEN 2 ELSE 3 END,r.code LIMIT 1`, username, input.Password).Scan(&userID, &role)
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, 401, "invalid_credentials", "نام کاربری یا رمز عبور اشتباه است.")
		return
	}
	if err != nil {
		problem(w, 500, "internal_error", "ورود انجام نشد.")
		return
	}
	s.startSession(w, r, userID, role)
}
