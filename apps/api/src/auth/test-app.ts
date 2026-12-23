import { createApp, type AppOptions } from "../app";
import { testDatabase } from "../db/test-database";

export function createDatabaseTestApp(options: AppOptions) {
  const client = testDatabase();
  return { app: createApp(client, options), close: () => client.end() };
}
