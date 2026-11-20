# Basalam sales-channel integration

Basalam is implemented as an independent marketplace channel. The local store
is authoritative for catalog, price, and available inventory. Vendor parcels
flow from Basalam to the local administration panel and fulfilment actions flow
back to Basalam.

## Configuration

Create an OAuth client in Basalam and register this exact callback URL:

```text
https://<store-domain>/api/v1/integrations/basalam/callback
```

The webhook endpoint is:

```text
https://<store-domain>/api/v1/integrations/basalam/webhook
```

Client ID, Client Secret, callback URL, webhook URL and sync switches are saved
from **Admin > Service settings**. Client Secret, access token, optional refresh
token and the generated webhook secret are encrypted with the existing
`SETTINGS_ENCRYPTION_KEY`; none of them is returned by an API response.
`media_origin` must be the HTTPS public origin that serves product media. The
connector accepts relative media paths only from that exact origin, downloads
at most 12 MiB, validates an image content type, uploads it through Basalam's
official `/v1/files` endpoint and caches the returned file ID per local media
record.

The default requested scopes are:

```text
vendor.profile.read vendor.product.read vendor.product.write
vendor.parcel.read vendor.parcel.write order-processing
```

After saving the settings, use **Connect to Basalam**, approve the vendor
account, return to the panel and register the webhook.

## Catalog mapping

Every local primary category must be mapped to a Basalam category ID before its
products can be published. Preparation days and packaged weight can be defined
per category.

Simple products are created automatically. Existing products and multi-variant
products can be linked by SKU from the external-key operator using:

```text
product_id
product_id:variation_id
```

Multi-variant creation is deliberately blocked until Basalam property IDs are
mapped. The admin workspace maps every local variant option to the official
Basalam `property` and `value`; the connector then sends those exact pairs in
the product `variants` payload. This prevents creating variants with guessed
category properties.

Catalog mutations enqueue `basalam_sync_jobs`. The worker has stale-lock
recovery, exponential retry and visible errors in the admin panel. Prices are
kept in local rial and divided by the configurable `price_divisor` only at the
Basalam boundary.

## Orders and webhooks

Vendor parcels are reconciled every five minutes and can also be refreshed from
the panel. Webhooks are authenticated with a random
`X-Dysonkala-Webhook-Token` header registered by the backend. Raw webhook
messages are inserted idempotently and a full parcel reconciliation remains the
source of recovery if a webhook is delayed or duplicated.

The administration APIs support the Basalam preparation and posted transitions.
Posting requires the official Basalam shipping-method ID and may include a
tracking code.

The current official SDK does not implement authorization-code token refresh.
When the access token approaches expiry the panel reports that reconnection is
required instead of silently continuing with an expired token.
