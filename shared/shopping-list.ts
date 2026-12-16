import type { InferOutput } from "valibot";
import type { belowMinimumDrinkSchema, wishGroupSchema, shoppingListSchema } from "./public-wire";

export type BelowMinimumDrink = InferOutput<typeof belowMinimumDrinkSchema>;

export type WishedProduct = InferOutput<typeof wishGroupSchema>;

export type ShoppingList = InferOutput<typeof shoppingListSchema>;
