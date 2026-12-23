// Builds the web app and runs the browser tests in a disposable database. Arguments go to Playwright.
import { run, withTestDatabase } from "./test-database";

const built = await run(["run", "build"], { cwd: "apps/web" });
if (built !== 0) process.exit(built);
process.exit(
  await withTestDatabase((url) => run(["run", "playwright", "test", ...process.argv.slice(2)], { env: { TEST_DATABASE_URL: url } })),
);
