# Development

## Run it

You need [Bun](https://bun.sh/) and Docker with Compose. Use Node.js 26 for Node-based development tooling; the application itself runs on Bun.

```sh
bun install --frozen-lockfile
cp .env.example .env
bun run dev
```

`bun run dev` starts PostgreSQL on `127.0.0.1:5547`, applies migrations and starts the API on `127.0.0.1:3103` and the web app on <http://127.0.0.1:5175>. Ctrl+C stops the API and web app. To stop PostgreSQL and keep its data, run `docker compose -f deploy/compose.dev.yaml down`.

## Sign in

`.env.example` turns on local sign-in, so the sign-in page offers **Lokal admin** and **Lokal medlem** without CSK Hub. Scripts can post `{"role": "admin"}` or `{"role": "member"}` to `/api/auth/dev/sign-in`. It works only with `NODE_ENV=development`, and the API refuses to start with it unless `DATABASE_URL` is the local development database.

To try Hub sign-in locally, set the [Hub settings](operations.md#hub-sign-in) in `.env`.

## Sample data

An empty database is fine for most work. For a year of realistic history, fill an empty, migrated database that you can throw away:

```sh
DEMO_DATABASE_URL=postgres://user:password@localhost:5432/klokkylen_demo bun run db:seed:demo
```

It saves records through the same code as the app, including voids, backdated records and part-full bottles, and refuses a database that already has inventory. Shared dev runs the same command in the API image, where `ENVIRONMENT=development` lets it use `DATABASE_URL`. `REFERENCE_DATABASE_URL=… bun run db:seed:reference` adds only a product catalogue and can be run again.

Receipt images need S3 settings (see `.env.example`). Everything else works without them.

## Change the database

1. Edit `apps/api/src/db/schema.ts`.
2. Run `bun run db:generate --name=<migration-name>`.
3. Check it with `bun run db:check` and apply it with `bun run db:migrate`, which reads `DATABASE_URL` from the environment or `.env`.

## Change the API

Wire schemas live in `shared/`, and each route has an `operation()` description beside it. After changing either, run `bun run generate:api` and commit the updated `contracts/openapi.json` and `apps/web/src/api/generated`. Generation fails if a route has no description. The generator is installed independently in `tools/openapi-client/` with its own frozen lockfile: Hey API uses the TypeScript 6 compiler API, while the application uses TypeScript 7.

## Conventions

- Import across workspaces from `@klokkylen/contracts/<feature>`. Use short relative imports within a feature and `~/` between web features.
- Keep URLs, queries and mutations in the feature that uses them. In the web app, `src/api` handles requests and `src/shared` holds only feature-neutral helpers.
- Swedish UI text follows the [glossary](domain/glossary.md).
- Interface components are shadcn/ui with the Base UI Luma style. Add one with `bunx shadcn@latest add <component> --cwd apps/web`.
- TanStack Router generates `apps/web/src/routeTree.gen.ts` during dev, build and type checking. Commit it with route changes.

## Before you open a pull request

```sh
bun run format
bun run typecheck && bun run lint && bun run test:unit
bun run test:integration
```

Also run `bun run check:generated` after an API or schema change, on a clean working tree. See [testing](testing.md) for running single suites and the browser tests. Maintainers can put a pull request on the shared dev server by commenting `/deploy`, and `main` or the latest stable release from Actions; see [shared dev](https://github.com/chalmers-choir/.github/blob/main/docs/shared-dev.md).

## Releases

Ordinary pull requests need no release edits. To release, follow [CSK's release guide](https://github.com/chalmers-choir/.github/blob/main/docs/releasing.md): change `VERSION`, and add the announcement in the same pull request. The Release check validates both and previews them.

Write the announcement for members in `releases/v<version>.json` in Swedish, English and German ([format](https://github.com/chalmers-choir/csk-shared/tree/main/packages/release-notes)). The app shows the Swedish text. If members won't notice the release, a reviewer can exempt it with the label `skip-whats-new`.

The start page announces only the running version, and `/changelog` keeps the history. Betas show outside production only, where `ENVIRONMENT` says so, so repeat their news in the stable announcement.
