# Klokkylen

Klokkylen is a project to track what’s in the fridge at Klok. It’s intended to integrate with CSK Hub alongside CSK Bookie.

## Local development

Install [Bun](https://bun.sh/) and Docker with Compose. From the repository root:

```sh
bun install --frozen-lockfile
cp .env.example .env
bun run dev
```

`bun run dev` starts PostgreSQL on `127.0.0.1:5547`, waits for it to become healthy, applies Drizzle migrations, and starts the Hono API and Vite client. It reads the database URL from `.env`. Open <http://127.0.0.1:5173>. The home page shows the drinks registered for the fridge. The API listens on `127.0.0.1:3000` by default.

Stop the API and web dev servers with Ctrl+C. To stop PostgreSQL and keep its data, run `docker compose -f deploy/compose.dev.yaml down`.

### Sign-in

Every page requires sign-in. Any signed-in CSK Hub member sees the fridge. Admins also get the liquor drawer, **Produktkatalog**, **Händelser**, **Sprit**, and **Lager**. The API enforces the same split. Hub makes a member an admin by putting `klokkyl_admin` in the `https://chalmerssangkor.se/claims/klokkylen-roles` UserInfo claim. Admins are active Hub administrators and current Sexmästeri members.

With `NODE_ENV=development` and `KLOKKYLEN_LOCAL_SIGN_IN=true`, as in `.env.example`, the sign-in page offers **Lokal admin** and **Lokal medlem**. They create ordinary sessions for two local accounts, without CSK Hub. The API refuses to start in this mode unless `DATABASE_URL` points to the local development database. `POST /api/auth/dev/sign-in` with `{"role": "admin"}` or `{"role": "member"}` does the same from scripts.

To sign in with CSK Hub, register a Login Client in Hub with the redirect URI `<KLOKKYLEN_ORIGIN>/api/auth/callback`, scopes `openid profile`, and the `klokkylen-access` claim group. Then set `KLOKKYLEN_ORIGIN`, `KLOKKYLEN_HUB_ISSUER`, `KLOKKYLEN_HUB_CLIENT_ID`, `KLOKKYLEN_HUB_CLIENT_SECRET` `KLOKKYLEN_COOKIE_SECRET` and `KLOKKYLEN_HUB_TOKEN_KEY` together. The cookie secret signs the short-lived sign-in cookie; generate it with `openssl rand -base64 32` and keep it different from the Hub client secret. Changing it only cancels sign-ins in progress. Generate a separate `openssl rand -base64 32` key for `KLOKKYLEN_HUB_TOKEN_KEY` to encrypt Hub access tokens. Rotating it signs Hub members out. The encryption migration signs out existing Hub sessions.

A session lasts four hours. During admin use, the API rechecks the claim through UserInfo at most every five minutes. Once the Hub token expires, the fridge stays available and admin work asks the member to renew their Hub sign-in.

The web app uses shadcn/ui with the Base UI Luma style. To add a component, run `bunx shadcn@latest add <component> --cwd apps/web`. Shared components live in `apps/web/src/shared/ui`. The rest of `shared/` is feature-neutral helpers; request handling lives in `apps/web/src/api`, and anything a feature owns stays in that feature.

Update `apps/api/src/db/schema.ts` and run `bun run db:generate --name=<migration-name>` to generate a migration. Check it with `bun run db:check` and apply it with `bun run db:migrate`. Migrations use `DATABASE_URL` from the environment or the local `.env` file.

Open **Produktkatalog** from the home page or go to `/admin/products`. Selling prices are saved as records; an incorrect price can be voided and entered again.

Open **Händelser** at `/admin/records` to see saved and voided records, filter them, inspect their movements and audit trail, or void a record. Choose **Ny inventering** or **Registrera inköp** to enter new records.

Open **Lager** from the home page or go to `/admin/inventory` to see **Aktuellt lagervärde** and **Historik**.

Open **Sprit** from the home page or go to `/admin/liquor` to see and manage bottles. Bottle actions appear in **Händelser**.

To run the inventory integration tests, apply the migrations to a disposable PostgreSQL database with `DATABASE_URL` pointing at it, then run `CATALOGUE_TEST_DATABASE_URL=<test-database-url> bun run test:db`. It refuses to run without the database URL. The tests write sample inventory records.

### Demo inventory

After applying the migrations to an empty demo database, run:

```sh
DEMO_DATABASE_URL=postgres://user:password@localhost:5432/klokkylen_demo bun run db:seed:demo
```

The seed runs in one transaction and requires an empty Klokkylen database. It generates the last 365 completed days in Oslo time, with opening stock and one or two stock counts per full calendar month. Counts can uncover extra stock or be voided and entered again after a recount. Sales range from quiet weeks to busier weeks and two Friday parties. Stock purchases refill only drinks that are low or sold out, with a delay that lets several drinks run low at once. The liquor selection includes individual bottle openings, emptyings and estimated fill levels. The seed also includes waste, representation, backdated records and shopping levels.

The [demo catalogue](apps/api/src/db/demo-catalogue.ts) links to the Systembolaget and ICA listings checked on 7 December 2026. It includes image URLs from the alcoholic drinks' Systembolaget detail pages. The seed uses the listed prices as a snapshot across the year, adds SEK 2 to each can's purchase cost, and rounds the selling price up to the next whole krona when needed. ICA lists its prices with pant included. The seed assumes SEK 2 pant per ICA can and subtracts it to get the drink cost. Liquor is tracked by bottle with a purchase cost.

## CSK-managed hosting

`bun run build` produces `apps/api/dist/main.js` and `apps/web/dist/`. Run the API with Bun and serve the web build from the same origin, forwarding `/api/*` to the API. Supply `DATABASE_URL` for the dedicated Klokkylen PostgreSQL database and apply migrations before starting the API. See [ADR 0001](docs/adr/0001-follow-bookie-stack-on-csk-hosting.md).

The stock purchase rename requires a coordinated deployment. Pause traffic, apply the `rename-stock-purchases` migration, and publish the matching API and web build before restoring traffic. The old API build expects the original table names. Before restoring traffic, verify that an existing **Inköp** and its history open in the new build.

### Release images

[deploy/Dockerfile](deploy/Dockerfile) builds two images from the repository root:

| Target | Runs                                                                                                                                            | Port |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| `api`  | `bun src/main.ts`, the Hono API. `bun run db:migrate` in the same image applies migrations and exits. `bun run sessions:prune` prunes sessions. | 3000 |
| `web`  | Caddy with the SPA, the security headers and `/api/*` forwarded to `api:3000` ([Caddyfile](deploy/Caddyfile)).                                  | 8080 |

Name the API service `api` in Compose. In the web container, set `TRUSTED_PROXIES` to the HTTPS proxy's network range so rate limits see the client's address. Run migrations as a one-shot job from the `api` image before starting the API.

To declare a release, update `VERSION` and add `releases/vVERSION.json` with Swedish, English and German notes.
The [release-notes package](https://github.com/chalmers-choir/csk-shared/tree/main/packages/release-notes) defines the format.
Use `skip-whats-new` only for a reviewed exemption. Review the PR preview before merging.
Ordinary PRs need no release edits. See [releasing](https://github.com/chalmers-choir/.github/blob/main/docs/releasing.md)
and [deployment policy](https://github.com/chalmers-choir/csk-infra/blob/main/docs/deployment-policy.md).

### Request logs and database settings

Collect the API's JSON logs from stdout. Each response returns an `X-Request-ID` that matches the log entry with the HTTP status, registered route pattern and duration. Use the same ID to correlate database readiness and Hub sign-in or recheck outcomes. Monitor 5xx responses, latency, `/api/health` returning 503, and repeating Hub failures. Each unexpected 500 also logs an `unexpected-error` event with the same request ID, the error class and, for PostgreSQL errors, the SQLSTATE. Logs exclude request URLs, headers, bodies, exception messages and database parameters.

The API refuses state-changing requests that the browser marks as cross-site (`Sec-Fetch-Site`) or that carry a foreign `Origin`, and request bodies over 1 MiB. Each client, by session or else by address, may send 1200 requests and 240 writes a minute per server instance; past that the API answers 429 with `Retry-After`. If a reverse proxy rewrites `Host`, set `KLOKKYLEN_ORIGIN` to the public origin so older browsers that send only `Origin` are still accepted. Serve the web build with the security headers in [deploy/Caddyfile](deploy/Caddyfile).

The default PostgreSQL pool allows two connections per API process, with a 5-second connection timeout and 20-second idle timeout. Set `KLOKKYLEN_DB_POOL_MAX`, `KLOKKYLEN_DB_CONNECT_TIMEOUT_SECONDS` and `KLOKKYLEN_DB_IDLE_TIMEOUT_SECONDS` for the deployed process count and the database connection budget. Reserve capacity for migration and backup jobs. On hosts that accept PostgreSQL startup settings, `KLOKKYLEN_DB_STATEMENT_TIMEOUT_MS` also caps each statement. Verify pool limits and long-running queries on the chosen host before release.

### Sessions in production and restores

Expired sessions are rejected immediately and pruned at sign-in. Schedule `bun run --cwd apps/api sessions:prune` hourly against the deployment database to remove them during quiet periods. The job uses PostgreSQL time. Run it from the release checkout with `DATABASE_URL` supplied by the deployment's secret store.

Session rows contain a local token digest and the current Hub access token. Use encrypted, access-controlled backups and restrict backup and restore access to the designated CSK operators. Exclude session contents from logical backups with `pg_dump --exclude-table-data=klokkylen.sessions`. After restoring a backup that may include sessions, run `TRUNCATE TABLE klokkylen.sessions` on the restored database before admitting traffic. Keep `klokkylen.accounts` so audit actor references survive. Verify an old cookie receives `401` from `/api/auth/session`, then sign in again and verify the appropriate role.

Sessions from a different issuer are rejected as soon as the API uses the new issuer configuration. During an issuer cutover, clear `klokkylen.sessions` before admitting traffic and verify sign-in with the new Hub configuration.

## Portainer maintenance

Open a console in `api` in its default working directory. Run `bun cli.ts` for the interactive menu or `bun cli.ts --simple` for numbered choices. Choose Back or Exit to leave. Verify the target against the stack, since the banner uses `KLOKKYLEN_ORIGIN`.

Use `bun cli.ts health` or `bun cli.ts db check` for individual checks (exit 1 on failure). Table access does not prove all migrations ran. See `bun cli.ts db migration-help` for the separate migration job.

[Archived technical history](docs/release-history.md)

### Browser tests

Use a disposable PostgreSQL instance on loopback with user and database `klokkylen` for local sign-in. The test creates inventory records. Set `BROWSER_DATABASE_URL` to its connection URL and run from the repository root.

```sh
bun run playwright install --only-shell chromium
DATABASE_URL="$BROWSER_DATABASE_URL" bun run --cwd apps/api db:migrate
bun run --cwd apps/web build
bun run playwright test
```

Playwright starts the API on port 3411 and serves the build on port 4173. Open a failure trace with `bun run playwright show-trace test-results/*/trace.zip`. CI keeps the `browser-traces` artifact for seven days.

## Receipt storage

Follow the [CSK storage setup](https://github.com/chalmers-choir/csk-infra/blob/main/docs/storage.md). Each Garage environment has a private `klokkylen` bucket and a separate read/write key scoped to it. Set the API's `S3_BUCKET=klokkylen`, `S3_REGION=garage`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` and `S3_ENDPOINT`. Local development without credentials still supports inventory work.

| Environment | S3_ENDPOINT                           | Allowed Klokkylen origin                     |
| ----------- | ------------------------------------- | -------------------------------------------- |
| Production  | https://s3.chalmerssangkor.se         | https://klokkylen.chalmerssangkor.se         |
| Staging     | https://staging-s3.chalmerssangkor.se | https://staging-klokkylen.chalmerssangkor.se |
| Dev         | https://dev-s3.chalmerssangkor.se     | https://dev-klokkylen.chalmerssangkor.se     |

Use the shared public S3 hostname for both the API and the browser. Path-style requests use `/klokkylen/` on that host. CSK infrastructure derives the bucket's CORS origin from Klokkylen's `PUBLIC_HOST`. Check OPTIONS and a signed upload from each web origin after rollout. Keep credentials server-side. For previews use an isolated bucket and explicitly allow the preview origin. If the S3 hostname differs, update Caddy's connect-src.

The shared ingress allows up to 100 MB per upload request. Klokkylen compresses receipts in the browser and checks the actual upload against its own 150,000-byte limit before publication. Oversized temporary uploads expire through cleanup. Keep signed query strings out of access logs. Test a replacement and removal, then check cleanup and recovery as described in [ADR 0004](docs/adr/0004-private-receipts-in-garage.md).
