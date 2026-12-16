import type { InferOutput } from "valibot";
import type { inventoryFiguresSchema, valuationSchema } from "./public-wire";
export const inventoryViews = ["drinks", "liquor"] as const;
export type InventoryView = (typeof inventoryViews)[number];

export const inventoryViewLabels: Record<InventoryView, string> = { drinks: "Burkar och flaskor", liquor: "Sprit" };

export type InventoryFigures = InferOutput<typeof inventoryFiguresSchema>;

export type InventoryValuation = InferOutput<typeof valuationSchema>;
