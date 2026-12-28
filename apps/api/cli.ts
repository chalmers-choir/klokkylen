import { type Command, maintenance, targetLabel } from "@chalmers-choir/maintenance";
import { SQL } from "bun";
import { drizzle } from "drizzle-orm/postgres-js";
import { openDatabase } from "./src/db/connection";
import { readPort } from "./src/runtime";
import { findMissingReceipts } from "./src/stock-purchases/receipt-storage";
import { receiptStorage, receiptStatus } from "./src/storage";

const { env } = process;

async function health() {
  const response = await fetch(`http://127.0.0.1:${readPort(env)}/api/health`, {
    signal: AbortSignal.timeout(5000),
    redirect: "error",
  });
  if (response.status !== 200) throw new Error();
  console.log("API health endpoint returned HTTP 200.");
}

async function database() {
  const url = env.DATABASE_URL;
  if (!url) throw new Error();
  const db = new SQL(url, { max: 1, connectionTimeout: 5 });
  try {
    await db`select 1 from klokkylen.accounts, klokkylen.catalogue_changes limit 0`;
    console.log("klokkylen.accounts and klokkylen.catalogue_changes are readable. Migration history was not checked.");
  } finally {
    await db.close();
  }
}

async function storage() {
  const status = receiptStatus(env);
  if (status.startsWith("✗")) console.log(status);
  const bucket = receiptStorage(env);
  const client = openDatabase(env);
  if (!bucket || !client) throw new Error();
  try {
    const { count, missing } = await findMissingReceipts(drizzle({ client }), bucket);
    console.log(
      [
        "File storage answers. Uploading was not checked.",
        `Receipt images: ${count}. Missing from storage: ${missing.length}.`,
        ...missing.map(({ purchaseId, objectKey }) => `  purchase ${purchaseId}: ${objectKey}`),
      ].join("\n"),
    );
    if (missing.length) throw new Error();
  } finally {
    await client.end();
  }
}

function migrations() {
  console.log(
    "Check the migrate service logs and exit status for this release in Portainer. " +
      "Redeploy the reviewed stack to run bun run db:migrate before startup. " +
      "Keep database owner credentials in migrate only.",
  );
}

const commands: Command[] = [
  { group: "Diagnostics", id: "health", label: "Check API health", effect: "read", run: health },
  { group: "Database", id: "db check", label: "Check table access", effect: "read", run: database },
  { group: "Database", id: "db migration-help", label: "Show migration instructions", effect: "read", run: migrations },
  { group: "Storage", id: "storage check", label: "Check file storage and find missing receipt images", effect: "read", run: storage },
];

const target = targetLabel(env.APP_ORIGIN, ["klokkylen.chalmerssangkor.se"], "staging-klokkylen.chalmerssangkor.se");
process.exitCode = await maintenance("Klokkylen", target, commands);
