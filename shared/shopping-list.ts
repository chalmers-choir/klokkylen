import type * as z from "zod";
import type { belowMinimumDrinkSchema, wishGroupSchema, shoppingListSchema } from "./public-wire";

export type BelowMinimumDrink = z.output<typeof belowMinimumDrinkSchema>;

export type WishedProduct = z.output<typeof wishGroupSchema>;

export type ShoppingList = z.output<typeof shoppingListSchema>;
