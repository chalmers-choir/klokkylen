import { defaultPourMl } from "@klokkylen/contracts/catalogue";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { logCatalogueChange } from "../catalogue/changes";
import { listedProduct } from "../catalogue/queries";
import { withInventoryTransaction } from "../inventory/transaction";
import { referenceCatalogue, systembolagetImage } from "./reference-catalogue";
import { products } from "./schema";

const databaseUrl = process.env.REFERENCE_DATABASE_URL;
if (!databaseUrl) throw new Error("Set REFERENCE_DATABASE_URL to the migrated PostgreSQL database to fill.");

// Fills only the product catalogue: no records, stock or prices. A product whose name already exists is left as it is,
// so the script can be run again.
const client = postgres(databaseUrl, { max: 1, connect_timeout: 5 });
try {
  const db = drizzle({ client });
  await withInventoryTransaction(db, async (tx) => {
    for (const { imageId, purchasePriceMinor, ...product } of referenceCatalogue) {
      const [existing] = await tx
        .select({ id: products.id })
        .from(products)
        .where(and(listedProduct, eq(sql`lower(${products.name})`, product.name.toLowerCase())));
      if (existing) {
        console.log(`Skipped ${product.name}, it is already in the catalogue.`);
        continue;
      }
      const [added] = await tx
        .insert(products)
        .values({
          ...product,
          imageUrl: systembolagetImage(imageId),
          defaultPurchasePriceMinor: purchasePriceMinor,
          pourMl: product.kind === "liquor" ? defaultPourMl : null,
        })
        .returning({ id: products.id });
      await logCatalogueChange(tx, added!.id, "register", null);
      console.log(`Added ${product.name}.`);
    }
  });
} finally {
  await client.end();
}
