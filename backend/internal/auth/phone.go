package auth

import (
	"fmt"
	"regexp"
	"strings"
)

var iranMobile = regexp.MustCompile(`^989\d{9}$`)

func NormalizeIranianMobile(input string) (string, error) {
	replacer := strings.NewReplacer("۰", "0", "۱", "1", "۲", "2", "۳", "3", "۴", "4", "۵", "5", "۶", "6", "۷", "7", "۸", "8", "۹", "9", "٠", "0", "١", "1", "٢", "2", "٣", "3", "٤", "4", "٥", "5", "٦", "6", "٧", "7", "٨", "8", "٩", "9", " ", "", "-", "", "(", "", ")", "")
	value := replacer.Replace(strings.TrimSpace(input))
	value = strings.TrimPrefix(value, "+")
	if strings.HasPrefix(value, "0098") {
		value = value[2:]
	}
	if strings.HasPrefix(value, "09") {
		value = "98" + value[1:]
	}
	if !iranMobile.MatchString(value) {
		return "", fmt.Errorf("invalid Iranian mobile number")
	}
	return "+" + value, nil
}
