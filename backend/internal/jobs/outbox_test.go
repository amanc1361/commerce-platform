package jobs

import (
	"testing"
	"time"
)

func TestRetryDelayIsBounded(t *testing.T) {
	if got := retryDelay(1); got != time.Second {
		t.Fatalf("first retry = %s", got)
	}
	if got := retryDelay(100); got != 15*time.Minute {
		t.Fatalf("maximum retry = %s", got)
	}
}
