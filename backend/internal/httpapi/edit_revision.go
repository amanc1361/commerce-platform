package httpapi

import "net/http"

func requireEditRevision(w http.ResponseWriter, revision *int64) bool {
	if revision == nil || *revision < 0 {
		problem(w, 428, "revision_required", "پیش از ذخیره، آخرین نسخهٔ اطلاعات را دریافت کنید؛ تغییرات فرم را نگه دارید.")
		return false
	}
	return true
}

func editConflict(w http.ResponseWriter) {
	problem(w, 409, "record_changed", "این اطلاعات در جای دیگری تغییر کرده است. تغییرات فرم شما حفظ شده؛ پیش از ذخیره، نسخهٔ تازه را بررسی کنید.")
}
