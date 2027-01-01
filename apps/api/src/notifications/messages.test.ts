import { expect, test } from "bun:test";
import { nameDrinks } from "./messages";

test("names up to four drinks, then counts the rest", () => {
  expect(nameDrinks(["Festis"])).toBe("Festis");
  expect(nameDrinks(["A", "B", "C", "D"])).toBe("A, B, C och D");
  expect(nameDrinks(["A", "B", "C", "D", "E"])).toBe("A, B, C och 2 till");
});

test("stays within what Hub accepts for the longest names", () => {
  expect(nameDrinks(Array.from({ length: 4 }, () => "x".repeat(160)))).toHaveLength(400);
});
