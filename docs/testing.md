# Testing

| Command                    | What it runs                                                 | Needs                      |
| -------------------------- | ------------------------------------------------------------ | -------------------------- |
| `bun run test:unit`        | Every `*.test.ts` except integration suites                  | Nothing                    |
| `bun run test:integration` | Every `*.integration.test.ts`: the API against PostgreSQL    | The development PostgreSQL |
| `bun run test:e2e`         | `apps/web/browser-tests/*.e2e.ts`: the built app in Chromium | The development PostgreSQL |

Tests sit beside the code they cover. The [shared CI](https://github.com/chalmers-choir/.github/blob/main/docs/continuous-integration.md) runs all three on every pull request, and `bun audit`, which fails when a dependency has a known advisory.

## Integration tests

The command creates a database, migrates it, runs the suites and drops it again. It uses the development PostgreSQL unless `TEST_DATABASE_URL` names another local server. Pass a path to run one suite:

```sh
bun run test:integration apps/api/src/ledger
```

New suites connect with `testDatabase()` from `apps/api/src/db/test-database.ts`. It fails without a database instead of skipping. `apps/api/src/auth/test-app.ts` and `test-access.ts` sign requests in.

## Browser tests

Install the browser once with `bun run playwright install --only-shell chromium`. `bun run test:e2e` then builds the web app and runs the tests in a database of its own, on the same server as the integration tests. Arguments go to Playwright, such as `bun run test:e2e receipts`.

These flows are covered, because they would hurt most if they broke. Rules and edge cases belong in the faster suites.

| File               | Flow                                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------- |
| `catalogue.e2e.ts` | Sign in, add a drink, and find it as a member on a phone. Members can't open the admin pages        |
| `inventory.e2e.ts` | Buy, count, write off and void, then report a drink as empty                                        |
| `stock.e2e.ts`     | Resume a stock count and save it once on a bad connection, open and empty a bottle, answer a report |
| `receipts.e2e.ts`  | Add a picture of a receipt, with simulated storage                                                  |
| `phone.e2e.ts`     | Keep the menu clear of an iPhone's status bar, rounded corners and home indicator                   |

The tests share a database and run side by side, so give every drink a unique name. `support.ts` signs in and adds drinks.

Playwright starts the API on port 3411 and the built web app on 4173. After a failure, open the trace with `bun run playwright show-trace test-results/*/trace.zip`. CI keeps it for seven days as `browser-test-results`.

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
