package storefront

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

func TestSharedContentListContract(t *testing.T) {
	raw, err := os.ReadFile("../../../contracts/content-list-cases.json")
	if err != nil {
		t.Fatal(err)
	}
	var corpus struct {
		Field      Field `json:"field"`
		Validation []struct {
			Name, Raw, Kind, Token string
			Repeat                 int
			Valid                  bool
		} `json:"validation"`
		Sources []struct {
			Name, Before, After string
			Valid               bool
		} `json:"sources"`
	}
	if err = json.Unmarshal(raw, &corpus); err != nil {
		t.Fatal(err)
	}
	for _, c := range corpus.Validation {
		t.Run(c.Name, func(t *testing.T) {
			err := validateContentList(strings.ReplaceAll(c.Raw, "$REPEAT", strings.Repeat(c.Token, c.Repeat)), c.Kind, corpus.Field)
			if (err == nil) != c.Valid {
				t.Fatalf("valid=%v want=%v err=%v", err == nil, c.Valid, err)
			}
		})
	}
	for _, c := range corpus.Sources {
		t.Run(c.Name, func(t *testing.T) {
			if got := sameListSources(c.Before, c.After); got != c.Valid {
				t.Fatalf("sources=%v want=%v", got, c.Valid)
			}
		})
	}
}
