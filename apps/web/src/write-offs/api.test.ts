import { expect, spyOn, test } from "bun:test";
import type { WriteOff } from "@klokkylen/contracts/write-offs";
import { saveWriteOff } from "./api";

const time = "2026-12-09T09:00:00.000Z";
const productId = crypto.randomUUID();
const saved: WriteOff = {
  id: crypto.randomUUID(),
  kind: "waste",
  status: "saved",
  effectiveAt: time,
  recordedAt: time,
  reason: "broken",
  accountId: null,
  savedBy: null,
  backdatingReason: null,
  voidedAt: null,
  voidedBy: null,
  voidReason: null,
  note: null,
  lines: [{ id: crypto.randomUUID(), productId, quantity: 2, note: null }],
  movements: [
    { productId, bottleId: null, quantity: -2, unitCostMinor: 1000, balanceBefore: 2, balanceAfter: 0, averageCostAfterMinor: 1000 },
  ],
};

test("a malformed successful save keeps the operation key for the retry", async () => {
  const body = { effectiveAt: time, reason: "broken" as const, lines: [{ productId, quantity: 2 }] };
  const fetch = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ ...saved, reason: "stolen" }, { status: 201 }))
    .mockResolvedValueOnce(Response.json(saved, { status: 201 }));
  try {
    expect(await saveWriteOff("waste", body).catch((error: unknown) => error)).toMatchObject({ status: 502, code: "INVALID_RESPONSE" });
    expect(await saveWriteOff("waste", body)).toEqual(saved);
    const operationKeys = fetch.mock.calls.map(([request]) => (request as Request).headers.get("Idempotency-Key"));
    expect(operationKeys).toEqual([expect.any(String), operationKeys[0]]);
  } finally {
    fetch.mockRestore();
  }
});
