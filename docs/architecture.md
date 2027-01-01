# Architecture

Klokkylen is a web app and an API on one address, with one PostgreSQL database. It uses the same building blocks as CSK Bookie ([ADR 0001](adr/0001-follow-bookie-stack-on-csk-hosting.md)): Bun, Hono, Drizzle, React, Vite and TanStack Router and Query.

| Where                    | What                                                                               |
| ------------------------ | ---------------------------------------------------------------------------------- |
| `apps/web/src/<feature>` | Pages, components and API calls for one feature. `routes/` maps addresses to them. |
| `apps/web/src/api`       | Request handling, and the client generated from the contract.                      |
| `apps/api/src/<feature>` | Routes, queries and commands for one feature.                                      |
| `apps/api/src/ledger`    | The only code that posts stock movements.                                          |
| `apps/api/src/inventory` | The transaction and the safe retries that every stock write uses.                  |
| `apps/api/src/auth`      | Hub sign-in, sessions and access rules.                                            |
| `shared/`                | `@klokkylen/contracts`: wire schemas, labels, limits and types used on both sides. |
| `contracts/openapi.json` | The published API contract, generated from the routes.                             |
| `deploy/`                | Release images, the Caddy configuration and the development database.              |

A request goes from a web feature's `api.ts` through the generated client to a route, which parses the input with a schema from `shared/`, runs a query or command and answers with that route's reply schema. The browser checks the reply against the contract as well.

## Sign-in and access

Every page needs sign-in, and the API enforces access itself; hiding something in the web app isn't enough. Only sign-in and the health check are public. Separate CSK Ops diagnostics require a Hub-issued machine bearer token granted the diagnostics scope, never member or admin cookies.

|                                                                         | Member | Admin |
| ----------------------------------------------------------------------- | ------ | ----- |
| Fridge, hearts, empty reports, sending wishes                           | ✓      | ✓     |
| Liquor, catalogue, records, receipts, shopping list, values and history |        | ✓     |
| Notifications about empty reports and wishes                            |        | ✓     |

Hub decides who is an admin: active Hub administrators and current members of Sexmästeriet have `klokkyl_admin` in the `https://chalmerssangkor.se/claims/klokkylen-roles` claim. Hub keeps the membership rules. Klokkylen only reads the claim.

- A session lasts four hours. The browser holds a purpose-bound signed random token; the shared auth table stores its digest, verified Hub identity, expiry, and the Klokkylen account ID and admin claim captured at sign-in.
- Role changes take effect on the next sign-in, or when the current session expires; Hub access tokens are not retained. Back-channel logout is planned separately to invalidate sessions sooner.

Once the session is confirmed, the browser warms the fridge and, for admins only, the initial data of all admin tabs with the existing query cache. Queries keep their usual freshness and invalidation rules; record lists prefetch only their first page. A bounded group of managed product photos preloads at low priority. The usual session-scope cleanup cancels or removes private queries.

## Admin notifications

Admins can choose to hear about empty reports and wishes. Klokkylen decides what is sent and to whom, and [CSK Hub delivers it](https://github.com/chalmers-choir/csk-hub/blob/master/docs/architecture/notifications.md). The code is in [`notifications`](../apps/api/src/notifications).

1. Saving a report or a wish also adds it to its category's open group, in the same transaction. A Hub outage therefore never stops a member, and a saved report is never forgotten.
2. Ten minutes after its first entry, a group is sealed and sent as one notification. Later reports start a new group. The API looks for due groups every minute.
3. The text names only what still waits for an admin. If everything has been handled, nothing is sent.
4. Hub lists who is an admin at that moment, including those who haven't signed in to Klokkylen, and leaves out everyone who hasn't opted in.
5. A failed group is tried again every ten minutes for a day. Its ID is the idempotency key, so nobody is notified twice.

Both kinds are off until an admin turns them on under **Notiser**. Hub stores the choices by account, and push is turned on for each device in Hub. Without a deployed [Hub Service Client](operations.md#hub-service-client), and for local sign-in, the page says that notifications can't be used and no groups are saved.

## Stock writes

[The inventory guide](domain/inventory.md) explains the rules. In code:

- **One at a time.** Everything that changes stock, prices or what the fridge shows runs in the [inventory transaction](../apps/api/src/inventory/transaction.ts), which takes one database-wide lock first. Take it before any row lock and before reading anything the write depends on, and keep those reads in the transaction. This includes voids and catalogue changes that affect existing stock.
- **Database time.** A record's saved time is read from PostgreSQL after taking the lock, so the order of saved records is the order they happened in.
- **Safe retries.** A write may carry an `Idempotency-Key`. For 24 hours, the same account repeating the same request with that key gets the first answer back, and a different request with it gets 409. The key is saved in the same transaction as the record. The web app reuses its key until it gets a definite answer.
- **Consistent reads.** A page built from several queries reads them from one repeatable-read snapshot.

## Product photos

Product photos share the private bucket and image validation with receipts. The two features have separate access rules, limits and cleanup routines.

- The browser compresses local files. For links, the admin API fetches a direct image or a page’s Open Graph or Twitter preview and converts it to WebP. Each hop uses HTTPS on port 443 and connects to a checked public IPv4 address. The form requests the copy on preview or save. Product writes accept image data or removal. They cannot store a new external image link.
- The product request carries a compressed photo as a data URL. The API checks the decoded bytes, format and dimensions. It commits a pending `product_images` row, writes a fresh `products/<uuid>` object through shared storage and verifies it by reading it back. The inventory transaction attaches the new row, changes the product reference and retires the old row together.
- Catalogue, fridge and liquor queries return a relative API path or an older HTTPS link awaiting migration. Only the image request reads bytes. The API matches both IDs against the current attachment. Members can read only visible fridge drinks. Admins can also read inactive products and liquor. Old paths stop working on replacement or removal. Private browser caching revalidates the versioned photo URL on every request: after the same attachment and access checks, a matching ETag returns 304 without reading Garage. Receipts are never cached.
- Cleanup locks detached rows before deleting due objects and skips uploads in progress. Pending uploads expire after a day. Retired photos have a 90-day recovery window. Failed deletions become eligible again after an hour.

## Receipt images

Images are in a private Garage bucket, and PostgreSQL holds their details and order ([why](adr/0004-private-receipts-in-garage.md)).

1. The browser compresses the image to at most 150,000 bytes and sends one authenticated PUT with a fresh image ID and optional replacement ID. Retrying the same active upload is safe.
2. The API decodes the image. Shared storage writes one private object and verifies the bytes before the purchase is locked. The transaction checks the replacement, saves the order and retires the previous file together.
3. Admins request private previews on demand. The API checks the purchase and attachment before reading. Product photos have separate permissions.

Voiding keeps the evidence. A removed or replaced receipt disappears from previews immediately. The API attempts cleanup once at startup without delaying service, processing due files and detached receipts in bounded batches. The maintenance menu can run it again. Confirmed files remain recoverable for 90 days after retirement. Interrupted new uploads expire after a day. The purchase attachment table refers only to shared storage files.

## Change map

| Change          | Start here                                                                                                                                                                                                                                                  | Verify                                                                                          |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Stock rule      | [Posting rules](../apps/api/src/ledger/rules.ts), [posting](../apps/api/src/ledger/posting.ts), [re-posting](../apps/api/src/ledger/repost.ts), then [counts](../apps/api/src/stock-counts/save.ts) or [purchases](../apps/api/src/stock-purchases/save.ts) | `bun run test:integration apps/api/src/{ledger,stock-counts,stock-purchases,records,valuation}` |
| Value or profit | [Valuation](../apps/api/src/valuation/queries.ts), [profit](../apps/api/src/history/profit.ts), [history](../apps/api/src/history/inventory.ts)                                                                                                             | `bun run test:integration apps/api/src/valuation`                                               |
| API contract    | The schemas in [`shared/`](../shared) and `operation()` beside the route. Then [generate the client](development.md#change-the-api).                                                                                                                        | `bun run check:generated && bun run test:unit`                                                  |
| Route           | [API routes](../apps/api/src/app.ts) and the feature's `routes.ts`, or [web routes](../apps/web/src/routes). Say in `app.ts` if members may use it.                                                                                                         | `bun test apps/api/src/auth/access.test.ts` and the feature's suites                            |
| Database        | [Schema](../apps/api/src/db/schema.ts), then [generate a migration](development.md#change-the-database)                                                                                                                                                     | `bun run check:generated && bun run test:integration`                                           |

## Where Klokkylen differs from other CSK apps

Reviewed in December 2026 against Hub, Bookie and the organization's [runtime contract](https://github.com/chalmers-choir/.github/blob/main/docs/application-contract.md). The runtime contract, release process and shared packages are followed as they are. These differences are deliberate:

- **Routes are described with a small `operation()` helper**, where Hub and Bookie use `@hono/zod-openapi`. The schemas are Zod in all three. The helper is about 30 lines, and Zod writes the JSON Schema itself.
- **`shared/` holds the contracts package**, imported as `@klokkylen/contracts`. Generated contracts are in `contracts/`, as in Bookie.
- **Feature folders sit directly in `src/`**, and tests sit beside the code, as in Hub.

Hub discovery, login exchange, cookie/token primitives and shared PostgreSQL login/session storage use [CSK Shared auth](https://github.com/chalmers-choir/csk-shared/tree/main/packages/auth). Klokkylen owns the account and role snapshot, four-hour expiry, local sign-in and audit events. OIDC back-channel logout and longer sessions remain separate work.
