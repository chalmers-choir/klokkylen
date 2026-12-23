// Runs the database suites, or those named as arguments, in a disposable database.
import { run, withTestDatabase } from "./test-database";

const filters = process.argv.slice(2);
process.exit(
  await withTestDatabase((url) =>
    run(["test", ...(filters.length ? filters : [".integration.test."])], { env: { TEST_DATABASE_URL: url } }),
  ),
);
