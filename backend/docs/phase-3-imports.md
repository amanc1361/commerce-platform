# Phase 3: local JSON/CSV imports

The importer targets only `migrations_v2`. It never fetches a URL, scrapes a
website, or accepts destination UUIDs as relationships. Files must be uploaded
through the admin API or already exist below `IMPORT_ROOT` for the CLI.

## Safe workflow

1. Upload the file with `dry_run=true` (the admin form defaults to this).
2. Review every warning/error and the created/updated counts.
3. Upload the same file with `dry_run=false` to commit one transaction.
4. A committed checksum cannot be imported twice for the same `source`.

The `source` is a stable lowercase identifier such as `local_catalog`. Entity
relationships use `external_id` within that source. Variants use globally
unique SKU values. Prices are integer Iranian rials.

## JSON v1

The root is an object with `schema_version: 1` and optional `brands`,
`categories`, `attributes`, and `products` arrays. Products can nest variants
and media, while attributes can nest options. See the complete synthetic sample
in `examples/import/catalog.sample.json`.

Media uses `media_key`, not a URL. The key must identify an existing file below
`MEDIA_ROOT`; the importer creates its local `/media/...` URL. Category and
brand image URLs, when supplied, must also start with `/media/`.

## CSV domains

CSV files import one domain at a time and must be UTF-8. A UTF-8 BOM is accepted.
Unknown columns produce warnings and are ignored. Required columns are:

| Domain | Required columns |
| --- | --- |
| `brands` | `external_id,slug,name` |
| `categories` | `external_id,slug,name` |
| `attributes` | `external_id,code,name,data_type` |
| `attribute_options` | `external_id,attribute_external_id,label,value` |
| `products` | `external_id,slug,name` |
| `variants` | `product_external_id,sku,title` |
| `prices` | `sku,price_rial` |
| `inventory` | `sku,on_hand` |
| `media` | `product_external_id,kind,media_key` |

Import dependent CSV files in the table order. Separate multiple category
external IDs with `;`. `attributes_json` and `options_json` contain JSON objects.

## CLI

The CLI rejects files outside `IMPORT_ROOT`:

```powershell
docker compose run --rm --entrypoint /app/importer backend `
  -file /data/imports/catalog.sample.json `
  -source local_catalog `
  -dry-run=true
```

Use `-domain products` for a CSV file. Repeat with `-dry-run=false` only after a
successful report. Every run is stored in `import_jobs`.

## Draft spreadsheet import

The admin accepts four tab-separated columns copied from a spreadsheet, including a header row. The columns are name, SKU, price and stock, in any order. The admin normalizes amounts to integer IRR before submitting a JSON bundle with `schema_version: 2` and `create_only: true`. Each product must be a draft with one variant. This workflow checks the bundle using a dry run and requires a separate confirmation to submit it for storage. A slug or SKU collision aborts the transaction. Existing v1 and CSV imports retain their update behavior.

Upgrade the importer worker before enabling the new form. Earlier workers reject schema version 2. No schema migration is required.
