package auth

import (
	"strings"
	"testing"
	"time"
)

func TestRepeatedLoginAlwaysCreatesDistinctSessions(t *testing.T) {
	s := NewTokenService(strings.Repeat("a", 32), strings.Repeat("b", 32), time.Hour, time.Hour)
	seen := map[string]bool{}
	for i := 0; i < 100; i++ {
		_, refresh, e := s.Pair("same-user", "administrator")
		if e != nil {
			t.Fatal(e)
		}
		if seen[refresh] {
			t.Fatal("repeated login generated duplicate refresh token")
		}
		seen[refresh] = true
	}
}
