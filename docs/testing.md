# Testing

| Command                    | What it runs                                                 | Needs                      |
| -------------------------- | ------------------------------------------------------------ | -------------------------- |
| `bun run test:unit`        | Every `*.test.ts` except integration suites                  | Nothing                    |
| `bun run test:integration` | Every `*.integration.test.ts`: the API against PostgreSQL    | The development PostgreSQL |
| `bun run test:e2e`         | `apps/web/browser-tests/*.e2e.ts`: the built app in Chromium | A disposable database      |

Tests sit beside the code they cover. CI runs all three on every pull request. It also runs `bun audit`, which fails when a dependency has a known advisory.

## Integration tests

The command creates a database, migrates it, runs the suites and drops it again. It uses the development PostgreSQL unless `TEST_DATABASE_URL` names another local server. Pass a path to run one suite:

```sh
bun run test:integration apps/api/src/ledger
```

New suites connect with `testDatabase()` from `apps/api/src/db/test-database.ts`. It fails without a database instead of skipping. `apps/api/src/auth/test-app.ts` and `test-access.ts` sign requests in.

## Browser tests

The tests create inventory records, so use a PostgreSQL you can throw away, on this computer, with both user and database named `klokkylen` (local sign-in requires that).

```sh
export BROWSER_DATABASE_URL=postgres://klokkylen:<password>@127.0.0.1:<port>/klokkylen
bun run playwright install --only-shell chromium
DATABASE_URL="$BROWSER_DATABASE_URL" bun run --cwd apps/api db:migrate
bun run --cwd apps/web build
bun run test:e2e
```

Playwright starts the API on port 3411 and the built web app on 4173. After a failure, open the trace with `bun run playwright show-trace test-results/*/trace.zip`. CI keeps it for seven days as `browser-traces`.

## What inventory changes must keep true

The [invariants](domain/inventory.md#rules-that-must-hold) are the checklist. These suites guard them:

| Behaviour                                                        | Suite                                                         |
| ---------------------------------------------------------------- | ------------------------------------------------------------- |
| Any mix of posting, backdating and voiding equals a plain replay | `apps/api/src/ledger/ledger.property.integration.test.ts`     |
| Simultaneous writes happen one after the other                   | `apps/api/src/inventory/transaction.integration.test.ts`      |
| Counts, the zero check, surplus cost and found bottles           | `apps/api/src/stock-counts/stock-counts.integration.test.ts`  |
| Voiding, backdating limits and the record log                    | `apps/api/src/records/records.integration.test.ts`            |
| Values, profit and history agree                                 | `apps/api/src/valuation/valuation.integration.test.ts`        |
| Repeating a request doesn't save twice                           | The "retried" tests in the counts, records and reports suites |
