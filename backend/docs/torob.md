# Torob integration

The store implements the official Torob contracts in four independent parts. Each store keeps its
own settings and credentials in its own database; no credential is shared between deployments.

## Incoming endpoints

Register these HTTPS URLs for the store with Torob:

- Product API v3: `https://<store-domain>/torob_api/v3/products`
- Order tracking: `https://<store-domain>/torob/v1/orders`

Both endpoints validate `X-Torob-Token`, require token version `1`, accept only EdDSA, and validate
`exp`, `nbf`, and `aud` against the public request `Host`. Caddy routes these paths directly to the
backend so the external host is preserved for audience validation.

Every active variant is a Torob product. The variant UUID is the stable `page_unique`, while the
product UUID is `product_group_id`. Store prices remain in rial and are converted to integer toman
only in Torob responses.

## Admin configuration

Open **Admin > Service settings > Torob** and set:

- Store URL: the public HTTPS origin, for example `https://dysonkala.ir`.
- Domain: the domain registered in the Torob shop panel, for example `dysonkala.ir`.
- Product API v3: allows Torob to read the catalog.
- Product webhook: enables queued product-change notifications.
- Shop API: enables reading and managing Torob's view of products.
- Order tracking: explicitly allows Torob to read only attributed orders.

The Webhook bearer token is obtained from Torob support. The Shop API token is created on the
Torob panel API access page and is shown only once. Tokens are encrypted with the existing settings
encryption key and are never returned by the admin API.

## Product updates

Catalog outbox events also enqueue a Torob update. The dispatcher batches at most 100 variants,
sends no more than one request every 3.1 seconds, and retries failures with backoff. Enabling the
integration reconciles all currently active products into the queue, so products created before the
integration was enabled are not missed.

## Order attribution

The storefront captures a valid `torob_clid` query parameter in HTTP-only cookies for seven days.
Checkout copies it to the order only while the attribution window is valid. The order endpoint
returns only attributed paid/completed or cancelled/refunded orders; pending orders and all orders
from other channels are excluded.

## Shop API admin endpoints

The backend exposes authenticated admin proxies so the UI never receives the Torob token:

- `GET /api/v1/admin/integrations/torob/shop`
- `POST /api/v1/admin/integrations/torob/products`
- `POST /api/v1/admin/integrations/torob/products/active`

These calls are protected by the existing settings permissions. The client only follows the fixed
`https://api.torob.com/shop-api/v1/` origin to prevent credential forwarding to another host.
