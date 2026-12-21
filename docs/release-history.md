# Klokkylen changelog

## Unreleased

- After [shared dev setup](https://github.com/chalmers-choir/csk-infra/blob/main/docs/dev.md),
  maintainers with write access can deploy a trusted PR from this repository by posting
  a new `/deploy` comment or running **Deploy PR to shared dev** on main.

- Operators can run `bun cli.ts` in the application container for read-only health and database checks.

## v0.2.0 — 2026-12-19

The health check reports `"ok"` and the version, like every CSK app. Nothing changes for members or administrators.

### Deployment

- **`/api/health` reports `"status":"ok"` and the version.** It answers 200 with
  `{"status":"ok","version":…}` (was `"ready"`) once the schema exists, and 503 with
  `"status":"unavailable"` before, the same shape as every CSK app. Anything that read `"ready"`
  must read `"ok"`; the stack's healthcheck only looks at the status code.

## v0.1.3 — 2026-12-19

### Configuration

- **Vercel is no longer supported.** `vercel.json`, the Vercel function entry, the `vercel-build`
  script and the Vercel Preview fallback for partial Hub settings are gone; the release images are
  the only deployment. Nothing changes for members or administrators.

## v0.1.2 — 2026-12-19

The first release from the `chalmers-choir` organization. Nothing changes for members or administrators.

### Before upgrading

- **The images move.** The repository now lives in the `chalmers-choir` organization, so releases
  publish `ghcr.io/chalmers-choir/klokkylen-api` and `klokkylen-web`. Earlier versions stay under
  `ghcr.io/liamcco`.

## v0.1.1 — 2026-12-18

The first release published as container images, for running on CSK's own server. Nothing
changes for members or administrators.

### Before upgrading

- **New images.** Each release is published as `ghcr.io/<owner>/klokkylen-api` and `klokkylen-web`, tagged with its version. The web image serves the app with Caddy and proxies `/api` to the API container.

## v0.1.0 — 2026-12-17

Klokkylen now tracks stock from purchase to the last pour. Administrators can see what to buy, investigate changes in stock and export statistics. Members get a new layout, dark mode and a confirmation before reporting an empty shelf.

### Before upgrading

- **Database rebuild.** The stock ledger replaces the previous schema and migration history. There is no in-place upgrade from v0.0.1. Back up existing data and plan any data transfer separately before switching to a freshly migrated database. See [ADR 0003](https://github.com/liamcco/klokkylen/blob/v0.1.0/docs/adr/0003-stock-ledger-with-void-instead-of-corrections.md).
- **Hub sign-in.** Configure independent secrets for `KLOKKYLEN_COOKIE_SECRET` and `KLOKKYLEN_HUB_TOKEN_KEY` following the [setup guide](https://github.com/liamcco/klokkylen/blob/v0.1.0/README.md#sign-in). The encryption migration signs out existing Hub sessions.

### For members

- Choose light or dark mode, or follow the device setting. Updated branding, app icons and loading feedback accompany the new layout.
- Confirm before reporting a drink as empty. Empty shelves are clearer and the alcohol-free shelf accepts drinks up to 0.5% ABV.
- Open **Nytt i Klokkylen** for Swedish release notes. Dismiss the summary or read the full history. Each browser remembers this separately for members and administrators.

### Stock and purchasing for administrators

- Use the mobile tab bar or desktop sidebar to reach **Lager**, including liquor, and **Att köpa**, a shopping checklist based on minimum and target levels.
- Record suppliers on purchases, count individual bottles, track opening and emptying, and record waste and representation by volume. Set shot sizes and prices.
- Resolve empty reports with a partial count. Backdated entries recalculate affected balances. Void incorrect records and enter them again, including prices and bottle operations.
- Browse **Händelser** with filters, movement details and an audit trail. Pagination removes the old 500-record history limit and covers purchases, counts and write-offs.

### Statistics and catalogue for administrators

- Review historical stock value, top sellers and estimated profit from count shortfalls. Export filtered statistics and records as Swedish CSV.
- Follow valuation warnings to affected products. Products and newly found bottles require purchase prices. Previously uncosted stock takes the next known purchase cost.
- Scan barcodes with improved camera recognition and zoom, preview image links and inspect field-level product changes. Catalogue forms fit smaller screens and report errors in Swedish.

### Security and maintenance

- Encrypt Hub tokens, isolate cookie signing, limit API request rates and check cross-site writes. Clear device drafts on sign-out and account changes.
- Validate API contracts with shared Valibot schemas and centralise error handling. CI checks database migrations, integration tests, formatting and linting. Added demo and reference catalogue seeds.

[Full comparison](https://github.com/liamcco/klokkylen/compare/v0.0.1...v0.1.0)

## v0.0.1 — 2026-12-10

Initial beta release.
