import { expect, test } from "bun:test";
import { createApp } from "../app";
import { signedInAsAdmin } from "../auth/test-access";

test("valuation reports an unavailable stock database", async () => {
  const response = await createApp(undefined, signedInAsAdmin).request("/api/valuation");
  expect(response.status).toBe(503);
});
