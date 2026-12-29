import { expect, test } from "bun:test";
import { memoryStorage } from "@chalmers-choir/storage";
import { drizzle } from "drizzle-orm/postgres-js";
import { testDatabase } from "../db/test-database";
import { receiptFiles } from "../stock-purchases/receipt-storage";
import { storageDiagnostics } from "./diagnostics";

test("app-owned receipt diagnostics read shared managed rows and bounded bucket metadata", async () => {
  const client = testDatabase();
  const live = crypto.randomUUID();
  const retired = crypto.randomUUID();
  const due = crypto.randomUUID();
  const deferred = crypto.randomUUID();
  const objects = {
    ...memoryStorage(),
    inventory: async () => ({
      items: [
        { key: "files/" + live, size: 3, lastModified: "2026-01-01T00:00:00Z" },
        { key: "files/" + retired, size: 5, lastModified: "2026-01-01T00:00:00Z" },
        { key: "legacy/private.jpg", size: 7, lastModified: "2026-01-01T00:00:00Z" },
      ],
    }),
  };
  try {
    const files = receiptFiles(drizzle({ client }), objects);
    const before = await files.diagnostics();
    await client`insert into storage_file(id,digest,delete_after,retry_after) values
      (${live}, repeat('a',64), null, null),
      (${retired}, repeat('a',64), now()+interval '1 day', null),
      (${due}, repeat('a',64), now()-interval '1 day', null),
      (${deferred}, repeat('a',64), now()-interval '1 day', now()+interval '1 hour')`;
    const diagnostics = storageDiagnostics(files);
    expect(await diagnostics.storage()).toMatchObject({
      state: "ok",
      values: {
        liveCount: before.database.live + 1,
        nonLiveCount: before.database.nonLive + 3,
        awaitingEligibilityCount: before.database.awaitingEligibility + 1,
        eligibleCount: before.database.eligible + 1,
        retryDeferredCount: before.database.retryDeferred + 1,
      },
    });
    const inventory = await diagnostics.inventory();
    expect(inventory).toMatchObject({
      state: "ok",
      values: {
        inventoryComplete: true,
        totalCount: 3,
        totalBytes: 15,
        observedLiveCount: 1,
        observedLiveBytes: 3,
        observedNonLiveCount: 1,
        observedNonLiveBytes: 5,
        observedUnmanagedCount: 1,
        observedUnmanagedBytes: 7,
        observedUnmatchedCount: 0,
        observedUnmatchedBytes: 0,
      },
    });
    expect(JSON.stringify(inventory)).not.toContain(live);
    expect(JSON.stringify(inventory)).not.toContain("legacy/private.jpg");
    expect(await client`select id from storage_file where id in (${live},${retired},${due},${deferred})`).toHaveLength(4);
  } finally {
    await client`delete from storage_file where id in (${live},${retired},${due},${deferred})`;
    await client.end();
  }
});
