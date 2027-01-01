# Operations

[csk-infra](https://github.com/chalmers-choir/csk-infra) runs Klokkylen: its [stack](https://github.com/chalmers-choir/csk-infra/blob/main/base/klokkylen/compose.yml), secrets, database and storage are set up there. This page covers what is specific to the app.

## What runs

[deploy/Dockerfile](../deploy/Dockerfile) builds two images.

| Image           | Runs                                                                               | Port |
| --------------- | ---------------------------------------------------------------------------------- | ---- |
| `klokkylen-api` | The API. The same image applies migrations with `bun run db:migrate` and exits.    | 3000 |
| `klokkylen-web` | Caddy with the web app, the security headers and `/api/*` forwarded to `api:3000`. | 8080 |

Run the migration as a one-off job before the API starts, from the same image. The API connects as a database user that can only read and write rows; only the migration job gets the owner's password.

On SIGTERM the API finishes open requests and closes the database before exiting. It gives up after 8 seconds.

## Configuration

The API checks its settings at startup and stops if one is set but invalid. The startup log lists which features are on.

The names follow the [application contract](https://github.com/chalmers-choir/.github/blob/main/docs/application-contract.md#configuration).

| Setting                                                                     | Purpose                                                                                                                                                      |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                                                              | Required. Klokkylen's own PostgreSQL database.                                                                                                               |
| `ENVIRONMENT`                                                               | `development` (shared DEV), `staging` or `production`, reported by `/api/health`. Local tests may use `test`. Betas are announced outside `production` only. |
| `APP_ORIGIN`                                                                | The public address, such as `https://klokkylen.chalmerssangkor.se`.                                                                                          |
| `OIDC_*`, `COOKIE_SECRET`                                                   | [Hub sign-in](#hub-sign-in).                                                                                                                                 |
| `API_CLIENT_ID`, `API_CLIENT_SECRET`                                        | Optional [Hub Service Client](#hub-service-client), API container only.                                                                                      |
| `S3_*`                                                                      | [Receipt images](#receipt-images). Required on deployed stacks.                                                                                              |
| `KLOKKYLEN_DB_POOL_MAX`                                                     | Connections per API process, 2 by default.                                                                                                                   |
| `KLOKKYLEN_DB_CONNECT_TIMEOUT_SECONDS`, `KLOKKYLEN_DB_IDLE_TIMEOUT_SECONDS` | 5 and 20 by default.                                                                                                                                         |
| `KLOKKYLEN_DB_STATEMENT_TIMEOUT_MS`                                         | Optional limit for each statement.                                                                                                                           |
| `API_HOST`, `PORT`                                                          | Set by the image.                                                                                                                                            |
| `TRUSTED_PROXIES` (web)                                                     | The HTTPS proxy's network, so rate limits see the visitor's address.                                                                                         |

The image sets `NODE_ENV=production` and `APP_VERSION`; a version from Compose is ignored. Startup requires the matching deployed HTTPS `APP_ORIGIN`, a valid `ENVIRONMENT` and version. Local development and tests use their explicit `NODE_ENV` and can omit the origin and environment. The latter is omitted from health responses when unset. The API listens on port 3000 unless a valid decimal `PORT` is provided. Authentication, image storage and normal logging consume the same validated runtime; storage maintenance validates it only when accessing the bucket.

## Hub sign-in

Register a Login Client in Hub with the redirect URI `<APP_ORIGIN>/api/auth/callback`, the scopes `openid profile` and the `klokkylen-access` claim group. Then configure the Login Client and cookie secret together. Shared auth derives the issuer from the validated deployed runtime; local Hub sign-in requires an explicit issuer. Leave the Login Client pair empty to disable Hub sign-in; incomplete credentials stop the API.

| Setting                                | Value                                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------ |
| `HUB_ISSUER`                           | Explicit Hub issuer for local sign-in; derived in deployed environments.                   |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | From the Login Client                                                                      |
| `COOKIE_SECRET`                        | `openssl rand -base64 32`. Signs sign-in and session cookies. Changing it signs users out. |

[Who may do what](architecture.md#sign-in-and-access) is described in the architecture guide. Moving to sign-in role snapshots invalidates existing sessions; members sign in again. A member’s admin role stays fixed for the four-hour session. Back-channel logout remains deferred. When switching to another Hub issuer, empty `public.auth_session` before letting people in.

## Hub Service Client

`API_CLIENT_ID` and `API_CLIENT_SECRET` are an optional, independent Service Client pair for outbound machine calls. Configure both in the API container, separately from the Login Client and cookie secret. Shared API validates the pair at deployed startup and derives the issuer and target origin from the deployment tier. The inbound diagnostics and maintenance checks do not use these credentials.

They turn on [admin notifications](architecture.md#admin-notifications). Grant the client these scopes on the Hub API in the same environment first:

| Scope                                        | Used to                                          |
| -------------------------------------------- | ------------------------------------------------ |
| `api:csk-hub.access.read`                    | Find who is a Klokkylen admin                    |
| `api:csk-hub.notifications.klokkylen.manage` | Send notifications and keep each admin's choices |

The startup log says whether notifications are on. `admin_notification.failed` is logged when Hub can't be reached or refuses. The notification isn't sent again; the report or wish is still in Klokkylen. Without the pair, everything else works and nothing is sent.

## CSK Ops diagnostics

Hub authorizes machine clients for the `api:klokkylen.diagnostics.read` scope for this environment's
canonical Klokkylen origin. Shared API derives the Hub issuer and audience from the deployed
runtime and checks the signed machine identity and required scope. It needs neither a Login Client
nor a receiver-side credential pair. Browser sessions and delegated user tokens do not authorize
these endpoints. Without a deployed runtime, the receiver returns 503.

- `GET /api/ops/feature-health` observes the application's feature health. Successful
  observations can be reused for 15 seconds; `checkedAt` is their original observation time,
  and `reuseMs` is the result's reuse duration (zero for uncached observations).
- `GET /api/ops/diagnostics` lists the two supported read-only diagnostics.
- `GET /api/ops/diagnostics/storage` returns managed-file counts, with the database cutoff in milliseconds.
- `GET /api/ops/diagnostics/storage-inventory` explicitly scans bounded bucket metadata. Observed
  counts/bytes are approximate; full totals are unknown for a partial scan. Inventory is reused
  for up to one minute, and overlapping requests share the same scan. A timed-out scan must
  actually settle before another starts.

- `GET /api/ops/maintenance` lists the available maintenance commands without running them.

Every response is non-cacheable. Read-only diagnostics expose no keys, file contents or
credentials. They do not replace the public health check or startup cleanup.

### Remote maintenance

`POST /api/ops/maintenance/storage-cleanup` runs bounded cleanup of receipts and product photos.
It requires the separately granted `api:klokkylen.maintenance.storage-cleanup.run` machine
scope. Only grant this scope to an authorized Ops service client in the matching environment's
Hub. The command accepts a version-bound UUID request and the operator ID asserted by Ops,
not a delegated Hub user. The audit log records the verified service and asserted operator
separately. The response reports detached, deleted and failed counts, or an unknown outcome
if the command cannot report its result. Do not automatically retry an unknown outcome.
The runner deduplicates recent requests in the running process, not across restarts. No
free-form CLI, unmanaged object deletion or other remote write is exposed.

## Product photos

Use the [same private bucket](#receipt-images) as receipts. Apply the migration before starting the API. Run the copy command below after rollout. Local development without S3 can still display older links. New photos require storage.

The browser accepts JPEG, PNG and WebP up to 10 MiB and 32 megapixels. Imports have the same source limits and allow up to 2 MiB of HTML. The API needs outbound DNS and HTTPS for imports. Sites that require cookies or JavaScript may need a file upload instead. The saved image fits within 1,024 × 1,024 pixels and 250,000 bytes. The catalogue allows 512 KiB for the whole JSON write including base64, and 16 KiB for a preview request.

After a storage change, save a photo and open the drink as a member. Replace the photo and check that the old address stops working. The shared registry diagnostics count receipt files. Product objects under `products/` appear as unmanaged in that inventory because their lifecycle belongs to `product_images`. Use `storage check` to verify both.

### Copy existing product photos

Run these commands in the intended environment’s **API container** after deploying the schema, API and web client. The first command lists eligible product IDs without downloading or changing anything. The second copies the photos one at a time.

```sh
bun cli.ts storage external-photos
bun cli.ts storage migrate-photos --yes
bun cli.ts storage check
```

This includes inactive products and skips removed ones. Each verified copy replaces the link only if the product still has that link. The catalogue records an edit with no user account for maintenance imports. A failed import leaves the original link in place. The command prints failed product IDs and exits with code 1 if any failed.

Rerun after an interruption or a temporary failure. Already copied photos are skipped. Run `storage external-photos` again to check what remains. For a permanently unavailable source, replace the photo in **Produktkatalog**. The same commands work after loading reference or demo data.

## Receipt images

Each environment has a private `klokkylen` bucket and its own key. [CSK's storage guide](https://github.com/chalmers-choir/csk-infra/blob/main/docs/storage.md) covers buckets, keys and CORS. Klokkylen adds these requirements:

- Configure all five S3 values on deployed stacks. Local development can omit all five values or configure a loopback endpoint and the private `klokkylen-local` bucket with region `garage`. Only the server connects to Garage.
- Apply database migrations before rolling out the API and web client together. Refresh old tabs. Roll forward or restore a paired backup if a deployment fails after changing the receipt schema. Confirm the restore window fits 90 days.
- Give the key read/write access only to this bucket.
- The API attempts cleanup once at startup without delaying requests. It processes due files and detached receipts in bounded batches, up to 1,000 of each per run; use the maintenance command for further work if needed.

After a storage change, upload, replace and remove a receipt from the web app.

## Health and logs

`GET /api/health` answers 200 with `status`, `version` and `environment` when the database responds and has Klokkylen's schema, and 503 otherwise.

[CSK Ops](https://github.com/chalmers-choir/csk-ops) queries Klokkylen's database, public address, Hub sign-in and image storage checks directly. Klokkylen does not run periodic feature probes itself, and these observations never affect `/api/health`.

The API logs one JSON object per line to stdout, in the [format all CSK apps share](https://github.com/chalmers-choir/.github/blob/main/docs/application-contract.md). Each request is logged as `request.completed` with its route pattern, status and duration, except successful health checks. Every response has an `X-Request-ID` that matches the `requestId` of its log lines, including those about the database, Hub sign-in and unexpected errors. Errors are logged with their message and stack, except database errors, whose message can repeat stored values. Addresses, headers and bodies are left out because they can hold personal data.

Unexpected browser exceptions can also emit `browser.error` in the same logs, even before sign-in. The shared reporter accepts bounded reports only from the configured origin. It sends an error category and, if available, a numeric built-asset fingerprint and line/column; no cookies, message, stack, page address, personal or form data. Expected API refusals and connection failures are not reported.

Sign-ins, changes to stock and products, exports and finished clean-ups are logged with IDs only.

Look out for 5xx responses, health answering 503 and repeated `auth.sign_in_failed` events. A failed sign-in has a `reason`.

A visitor may send 1,200 requests and 240 changes a minute to each API process, and gets 429 after that. Request bodies may be at most 1 MiB. Changes sent from another website are refused; if a proxy rewrites `Host`, `APP_ORIGIN` must be set for older browsers to get through.

## Maintenance menu

Open a console in the `api` container and run `bun cli.ts`, or `bun cli.ts --simple` for numbered choices. Check that the banner names the environment you meant. Single checks exit with 1 on failure:

```sh
bun cli.ts health
bun cli.ts db check
bun cli.ts storage check
```

`db check` proves the tables can be read, not that every migration has run. `storage check` reports unavailable current product photos and missing receipt images. It changes nothing, so it doesn't prove that uploads work.

To retire detached receipts and remove due files, run `bun cli.ts storage cleanup --yes` in the intended API container. It processes due files in bounded batches, reports deleted and failed files, and returns 1 on failure. Active photos, receipts and files within their retention window are not deleted. The existing retention deadlines are unchanged; failed deletions can be retried after their retry deadline.

## Sessions

Expired sessions and replay markers are removed once at API startup, without delaying requests. Expired sessions and login transactions are refused regardless of cleanup, and active sessions are unchanged. To run cleanup manually, use `bun cli.ts auth cleanup --yes` in the API container.

## Backup and restore

- Back up PostgreSQL and the image bucket together. Include `klokkylen.product_images`, `klokkylen.receipt_attachments` and `public.storage_file`.
- Leave ephemeral authentication data out of database dumps: use `--exclude-table-data` for `public.auth_session`, `public.auth_login` and `public.auth_logout`.
- After a restore, run `TRUNCATE TABLE public.auth_session, public.auth_login, public.auth_logout` before letting people in, and keep `klokkylen.accounts`, which the audit trail refers to. Check that an old cookie gets 401 from `/api/auth/session`.
- Before the API runs with S3 settings again, run `bun cli.ts storage check` with them. It must find no missing receipts or product photos. The API's clean-up deletes images that the restored database marks as removed.
