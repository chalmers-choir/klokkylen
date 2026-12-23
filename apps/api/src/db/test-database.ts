import postgres from "postgres";

/** Connects to the disposable database `bun run test:integration` creates. Without one the suite fails instead of skipping. */
export function testDatabase(options?: postgres.Options<{}>) {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("Database suites need a disposable database. Run them with bun run test:integration.");
  return postgres(url, options);
}
