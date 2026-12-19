package main

import (
	"bytes"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
)

// Inspect resource tags without executing the designer's scripts. Raw text
// elements are skipped; external CDNs and CSS-discovered resources require the
// separate browser acceptance command.
func checkPageAssets(page *url.URL, body []byte, checked map[string]bool) error {
	public, _ := url.Parse(os.Getenv("PUBLIC_URL"))
	assets := map[string]string{}
	add := func(raw, kind string) error {
		if raw == "" || strings.HasPrefix(raw, "data:") || strings.HasPrefix(raw, "blob:") {
			return nil
		}
		reference, err := url.Parse(raw)
		if err != nil {
			return fmt.Errorf("نشانی فایل قالب معتبر نیست")
		}
		resolved := page.ResolveReference(reference)
		if public != nil && resolved.Host == public.Host {
			resolved.Host = page.Host
			resolved.Scheme = page.Scheme
		}
		if resolved.Host != page.Host || resolved.Scheme != page.Scheme {
			return nil
		}
		if resolved.User != nil {
			return fmt.Errorf("نشانی فایل قالب نباید اعتبارنامه داشته باشد")
		}
		resolved.Fragment = ""
		assets[resolved.String()] = kind
		if len(assets) > 2000 {
			return fmt.Errorf("تعداد فایل‌های صفحه برای بررسی سلامت بیش از حد مجاز است")
		}
		return nil
	}
	for _, tag := range resourceTags(body) {
		attributes := tag.attributes
		var err error
		switch tag.name {
		case "script":
			err = add(attributes["src"], "script")
		case "img":
			err = add(attributes["src"], "image")
		case "video":
			err = add(attributes["poster"], "image")
		case "link":
			if strings.Contains(" "+strings.ToLower(attributes["rel"])+" ", " stylesheet ") {
				err = add(attributes["href"], "style")
			}
			if attributes["rel"] == "preload" && attributes["as"] == "font" {
				err = add(attributes["href"], "font")
			}
		}
		if err != nil {
			return err
		}
	}
	for target, kind := range assets {
		key := kind + ":" + target
		if checked[key] {
			continue
		}
		request, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
		if err != nil {
			return err
		}
		request.Header.Set("Cache-Control", "no-cache")
		response, err := pageClient.Do(request)
		if err != nil {
			return fmt.Errorf("فایل قالب قابل دریافت نیست")
		}
		data, readErr := io.ReadAll(io.LimitReader(response.Body, (32<<20)+1))
		response.Body.Close()
		typeName := strings.ToLower(response.Header.Get("Content-Type"))
		valid := kind == "image" && strings.HasPrefix(typeName, "image/") || kind == "style" && strings.HasPrefix(typeName, "text/css") || kind == "script" && (strings.Contains(typeName, "javascript") || strings.Contains(typeName, "ecmascript")) || kind == "font" && (strings.HasPrefix(typeName, "font/") || strings.HasPrefix(typeName, "application/font") || strings.Contains(typeName, "woff") || strings.Contains(typeName, "octet-stream"))
		if readErr != nil || len(data) == 0 || len(data) > 32<<20 || response.StatusCode != http.StatusOK || !valid {
			path, _ := url.Parse(target)
			return fmt.Errorf("فایل %s با نوع یا پاسخ معتبر دریافت نشد", path.EscapedPath())
		}
		checked[key] = true
	}
	return nil
}

type resourceTag struct {
	name       string
	attributes map[string]string
}

var htmlAttribute = regexp.MustCompile("([A-Za-z_:][-A-Za-z0-9_:]*)\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s\"'=<>`]+))")

func resourceTags(body []byte) []resourceTag {
	result := []resourceTag{}
	lower := bytes.ToLower(body)
	for at := 0; at < len(body); {
		offset := bytes.IndexByte(body[at:], '<')
		if offset < 0 {
			break
		}
		at += offset
		if bytes.HasPrefix(lower[at:], []byte("<!--")) {
			end := bytes.Index(lower[at+4:], []byte("-->"))
			if end < 0 {
				break
			}
			at += end + 7
			continue
		}
		start := at + 1
		end := start
		for end < len(body) && ((lower[end] >= 'a' && lower[end] <= 'z') || (lower[end] >= '0' && lower[end] <= '9') || lower[end] == '-') {
			end++
		}
		if end == start {
			at++
			continue
		}
		name := string(lower[start:end])
		attributesStart := end
		quote := byte(0)
		for end < len(body) {
			letter := body[end]
			if quote != 0 {
				if letter == quote {
					quote = 0
				}
			} else if letter == 34 || letter == 39 {
				quote = letter
			} else if letter == 62 {
				break
			}
			end++
		}
		if end == len(body) {
			break
		}
		if name == "script" || name == "link" || name == "img" || name == "video" {
			attributes := map[string]string{}
			for _, match := range htmlAttribute.FindAllStringSubmatch(string(body[attributesStart:end]), -1) {
				value := match[2]
				if match[3] != "" {
					value = match[3]
				}
				if match[4] != "" {
					value = match[4]
				}
				attributes[strings.ToLower(match[1])] = html.UnescapeString(value)
			}
			result = append(result, resourceTag{name, attributes})
		}
		at = end + 1
		if name == "script" || name == "style" || name == "textarea" || name == "title" {
			closing := bytes.Index(lower[at:], []byte("</"+name))
			if closing < 0 {
				break
			}
			at += closing
		}
	}
	return result
}
