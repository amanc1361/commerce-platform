#!/usr/bin/env python3
"""Initialize an owned installation through its real API, without replacing content."""
import argparse
import json
import re
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path


class SetupError(Exception):
    pass


class SameOriginRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, url):
        if urllib.parse.urlsplit(request.full_url)[:2] != urllib.parse.urlsplit(url)[:2]:
            response.close()
            raise SetupError("API redirected to another origin; check the domains.")
        return super().redirect_request(request, response, code, message, headers, url)


class API:
    def __init__(self, base):
        self.base = base.rstrip("/")
        self.token = None
        self.opener = urllib.request.build_opener(SameOriginRedirect())

    def request(self, path, method="GET", body=None):
        headers = {"Accept": "application/json"}
        if body is not None:
            headers["Content-Type"] = "application/json"
        if self.token:
            headers["Authorization"] = "Bearer " + self.token
        request = urllib.request.Request(
            self.base + path, method=method, headers=headers,
            data=json.dumps(body).encode() if body is not None else None,
        )
        try:
            with self.opener.open(request, timeout=20) as response:
                result = json.load(response)
        except urllib.error.HTTPError as error:
            # Do not print response bodies or credentials into installer logs.
            error.close()
            raise SetupError(f"API {method} {path} returned HTTP {error.code}") from None
        except (urllib.error.URLError, TimeoutError, ValueError):
            raise SetupError(f"Cannot read API {method} {path}; check service logs.") from None
        return result.get("data", result)


def discover_theme(shop_url, requested):
    if requested not in ("auto", "external"):
        return requested, None, None
    request = urllib.request.Request(shop_url.rstrip("/") + "/api/commerce/manifest")
    try:
        with urllib.request.build_opener(SameOriginRedirect()).open(request, timeout=20) as response:
            installed = json.load(response)
    except urllib.error.HTTPError as error:
        error.close()
        if error.code == 404:
            if requested == "external":
                raise SetupError("Custom frontend must expose /api/commerce/manifest; no default theme will be installed.") from None
            return "reference", None, None
        raise SetupError(f"Theme discovery returned HTTP {error.code}") from None
    except (urllib.error.URLError, TimeoutError, ValueError):
        raise SetupError("Cannot discover the installed theme.") from None
    manifest = installed.get("manifest", {})
    theme, version = manifest.get("id", ""), manifest.get("version", "")
    if not re.fullmatch(r"[a-zA-Z0-9_-]{1,80}", theme) or not re.fullmatch(r"[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}", version):
        raise SetupError("The deployed theme has an invalid id or version.")
    if manifest.get("contract_version") != 1:
        raise SetupError("Unsupported theme contract version.")
    sections = installed.get("sections", [])
    if not isinstance(sections, list) or not all(isinstance(value, str) for value in sections):
        raise SetupError("The deployed component registry is invalid.")
    if not isinstance(manifest.get("sections"), list):
        raise SetupError("The deployed section definitions are invalid.")
    if any(not isinstance(section, dict) or section.get("type") not in sections for section in manifest["sections"]):
        raise SetupError("The deployed components do not match the theme manifest.")
    return theme, manifest, set(sections)


def finish(api, shop_url, username, password, name, requested_theme, expected_epoch):
    # A healthy domain can accidentally point to another installation. Check the
    # local DB identity on BOTH origins before transmitting administrator secrets.
    for public_api in (api, API(shop_url.rstrip("/") + "/api/v1")):
        if public_api.request("/storefront/revision").get("epoch") != expected_epoch:
            raise SetupError("The domain points to a different database; correct DNS/proxy settings first.")
    login = api.request("/auth/password", "POST", {"username": username, "password": password})
    api.token = login.get("access_token")
    if not api.token:
        raise SetupError("Administrator login did not return an access token.")
    theme, manifest, installed_sections = discover_theme(shop_url, requested_theme)
    templates = api.request("/admin/storefront/templates")
    defaults = [item for item in templates if item["key"] == "default" and item["kind"] in ("home", "product", "category")]
    if {item["kind"] for item in defaults} != {"home", "product", "category"}:
        raise SetupError("The default page templates are missing; check migrations.")
    # Preflight all layouts before writing the public profile or any page pointer.
    if installed_sections is not None:
        for item in defaults:
            if not item.get("published_release_id"):
                if any(section["type"] not in installed_sections for section in item["document"]["sections"]):
                    raise SetupError("The theme does not support the initial page sections.")
    if manifest:
        api.request("/admin/storefront/themes", "POST", manifest)
    profile = api.request("/store-profile")
    if not profile.get("name", "").strip():
        profile["name"] = name
        profile["seo_title"] = profile.get("seo_title") or name
        api.request("/admin/store-profile", "PUT", profile)
    for template in defaults:
        if template.get("published_release_id"):
            continue
        document = template["document"]
        document["theme"] = theme
        if manifest:
            document["theme_version"] = manifest["version"]
        else:
            document.pop("theme_version", None)
        saved = api.request("/admin/storefront/templates/" + template["id"], "PUT", {
            "revision": template["revision"], "document": document,
        })
        api.request("/admin/storefront/templates/" + template["id"] + "/publish", "POST", {"revision": saved["revision"]})
    return theme


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api", required=True)
    parser.add_argument("--shop", required=True)
    parser.add_argument("--username", required=True)
    parser.add_argument("--password-file", required=True, type=Path)
    parser.add_argument("--name", required=True)
    parser.add_argument("--expected-epoch", required=True)
    parser.add_argument("--theme", choices=("auto", "external", "reference", "classic"), default="auto")
    parser.add_argument("--theme-output", required=True, type=Path)
    args = parser.parse_args()
    password = args.password_file.read_text().strip()
    if not password:
        raise SetupError("Administrator password file is empty.")
    theme = finish(API(args.api), args.shop, args.username, password, args.name, args.theme, args.expected_epoch)
    temporary = args.theme_output.with_suffix(".pending")
    temporary.write_text(theme + "\n")
    temporary.chmod(0o600)
    temporary.replace(args.theme_output)
    print("Store profile and initial published pages are ready.")


if __name__ == "__main__":
    try:
        main()
    except (SetupError, OSError) as error:
        raise SystemExit(str(error)) from None
