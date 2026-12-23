import { expect, test } from "bun:test";
import { readEnv } from "./env";

test("settings under their former names still work", () => {
  expect(
    readEnv({
      KLOKKYLEN_ORIGIN: "https://klokkylen.example",
      KLOKKYLEN_HUB_CLIENT_ID: "klokkylen",
      KLOKKYLEN_HUB_TOKEN_KEY: "key",
      API_PORT: "3001",
    }),
  ).toMatchObject({
    APP_ORIGIN: "https://klokkylen.example",
    OIDC_CLIENT_ID: "klokkylen",
    HUB_TOKEN_KEY: "key",
    PORT: "3001",
  });
});

test("the current name wins, unless Compose passes it empty", () => {
  expect(readEnv({ PORT: "3000", API_PORT: "3001" }).PORT).toBe("3000");
  expect(readEnv({ PORT: "", API_PORT: "3001" }).PORT).toBe("3001");
});
