import { expect, test } from "bun:test";
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

test("the receipt cleanup migration preserves managed attachments and drops legacy tickets and images", async () => {
  const url = new URL(process.env.TEST_DATABASE_URL!);
  if (!["127.0.0.1", "localhost"].includes(url.hostname) || !url.pathname.startsWith("/klokkylen_test_"))
    throw Error("Receipt migration tests require a disposable local test database");
  const name = "klokkylen_test_" + crypto.randomUUID().replaceAll("-", "");
  const admin = postgres(url.href, { max: 1 });
  const previous = await mkdtemp(join(tmpdir(), "klokkylen-receipt-migrations-"));
  try {
    await admin`create database ${admin(name)}`;
    const upgradeUrl = new URL(url);
    upgradeUrl.pathname = "/" + name;
    const client = postgres(upgradeUrl.href, { max: 1 });
    try {
      const migrations = resolve(import.meta.dir, "../../drizzle");
      const cleanup = "20261228060611_remove-legacy-receipts";
      for (const dir of await readdir(migrations)) {
        if (dir < cleanup) await cp(join(migrations, dir), join(previous, dir), { recursive: true });
      }
      const db = drizzle({ client });
      await migrate(db, { migrationsFolder: previous });
      const account = crypto.randomUUID();
      const purchase = crypto.randomUUID();
      const managed = crypto.randomUUID();
      const file = crypto.randomUUID();
      const retired = crypto.randomUUID();
      const legacy = crypto.randomUUID();
      const ticket = crypto.randomUUID();
      await client`insert into klokkylen.accounts(id, issuer, subject) values (${account}, 'test', 'migration')`;
      await client`insert into klokkylen.records(id, kind, effective_at, recorded_at)
        values (${purchase}, 'stock-purchase', now(), now())`;
      await client`insert into klokkylen.purchase_receipts(record_id) values (${purchase})`;
      await client`insert into storage_file(id, digest) values (${file}, 'test-digest')`;
      await client`insert into klokkylen.receipt_images(id, purchase_id, file_id, content_type, size, position, uploaded_by, uploaded_at)
        values (${managed}, ${purchase}, ${file}, 'image/png', 42, 2, ${account}, now())`;
      await client`insert into klokkylen.receipt_images(id, purchase_id, content_type, size, uploaded_by, uploaded_at, retired_at)
        values (${retired}, ${purchase}, 'image/png', 42, ${account}, now(), now())`;
      await client`insert into klokkylen.receipt_images(id, purchase_id, object_key, content_type, size, position, uploaded_by, uploaded_at)
        values (${legacy}, ${purchase}, ${"receipts/" + legacy}, 'image/png', 42, 1, ${account}, now())`;
      await client`insert into klokkylen.receipt_images(id, purchase_id, object_key, content_type, size, uploaded_by)
        values (${ticket}, ${purchase}, ${"receipts/" + ticket}, 'image/png', 42, ${account})`;
      await cp(join(migrations, cleanup), join(previous, cleanup), { recursive: true });
      await migrate(db, { migrationsFolder: previous });
      const [table] = await client`select to_regclass('klokkylen.receipt_images') as legacy`;
      expect(table?.legacy).toBeNull();
      const results = await client`select * from klokkylen.receipt_attachments`;
      expect(results).toHaveLength(2);
      expect(results.find((row) => row.id === managed)).toMatchObject({
        purchase_id: purchase,
        file_id: file,
        position: 2,
        uploaded_by: account,
        uploaded_at: expect.any(Date),
      });
      expect(results.find((row) => row.id === retired)).toMatchObject({ file_id: null, retired_at: expect.any(Date) });
      expect((await client`select digest from storage_file where id=${file}`)[0]?.digest).toBe("test-digest");
      expect((await client`select record_id from klokkylen.purchase_receipts where record_id=${purchase}`)[0]?.record_id).toBe(purchase);
      await expect(client`update storage_file set delete_after=now() where id=${file}`).rejects.toThrow();
    } finally {
      await client.end();
      await admin`drop database ${admin(name)} with (force)`;
    }
  } finally {
    await admin.end();
    await rm(previous, { recursive: true, force: true });
  }
}, 30000);
