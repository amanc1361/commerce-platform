package domain

import (
	"regexp"
	"strings"
)

var (
	// Keep the entire Latin designation, including manufacturer suffixes.
	titleModel = regexp.MustCompile(`(?:^|[[:space:]‌])مدل[[:space:]‌:：]+([A-Za-z0-9][A-Za-z0-9./_-]*(?: +[A-Za-z0-9][A-Za-z0-9./_-]*)*)(?:$|[[:space:]،,()])`)
	hasLetter  = regexp.MustCompile(`[A-Za-z]`)
	hasDigit   = regexp.MustCompile(`[0-9]`)
	identifier = regexp.MustCompile(`^(?:[0-9۰-۹٠-٩]{12,14}|[0-9۰-۹٠-٩]+(?:[.٫][0-9۰-۹٠-٩]+)?[Ee][+-][0-9۰-۹٠-٩]+)$`)
)

// StorefrontModel recovers explicit model codes for legacy imports. A conflicting
// model that could identify a different device requires an editor's review.
func StorefrontModel(name, stored string) string {
	stored = strings.TrimSpace(stored)
	if identifier.MatchString(stored) {
		stored = ""
	}
	match := titleModel.FindStringSubmatch(name)
	if len(match) == 0 || !hasLetter.MatchString(match[1]) || !hasDigit.MatchString(match[1]) {
		return stored
	}
	candidate := strings.TrimRight(match[1], ".")
	// Extra words may describe accessories or capacity. Extend a stored
	// prefix only when it has no digits and the remainder is a model code.
	if stored == "" {
		return candidate
	}
	if !hasDigit.MatchString(stored) && strings.HasPrefix(strings.ToLower(candidate), strings.ToLower(stored)+" ") {
		suffix := strings.TrimSpace(candidate[len(stored):])
		if !strings.Contains(suffix, " ") && hasDigit.MatchString(suffix) {
			return candidate
		}
	}
	return stored
}
