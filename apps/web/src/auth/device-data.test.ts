import { afterEach, beforeEach, expect, test } from "bun:test";
import { readThemeChoice, themeStorageKey } from "~/theme/theme";
import { claimDeviceData, forgetDeviceData } from "./device-data";

class MemoryStorage implements Storage {
  #items = new Map<string, string>();
  get length() {
    return this.#items.size;
  }
  clear() {
    this.#items.clear();
  }
  getItem(key: string) {
    return this.#items.get(key) ?? null;
  }
  key(index: number) {
    return [...this.#items.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.#items.delete(key);
  }
  setItem(key: string, value: string) {
    this.#items.set(key, value);
  }
}

const original = {
  local: Object.getOwnPropertyDescriptor(globalThis, "localStorage"),
  session: Object.getOwnPropertyDescriptor(globalThis, "sessionStorage"),
};
let local: MemoryStorage;
let session: MemoryStorage;

beforeEach(() => {
  local = new MemoryStorage();
  session = new MemoryStorage();
  Object.defineProperty(globalThis, "localStorage", { value: local, configurable: true });
  Object.defineProperty(globalThis, "sessionStorage", { value: session, configurable: true });
});

afterEach(() => {
  for (const [name, descriptor] of [
    ["localStorage", original.local],
    ["sessionStorage", original.session],
  ] as const) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

test("forgets Klokkylen drafts and retry keys but leaves other sites' data", () => {
  local.setItem("klokkylen:stock-purchase-draft", "{}");
  local.setItem("other-app", "kept");
  session.setItem("klokkylen:operation:abc", "key");
  forgetDeviceData();
  expect(local.getItem("klokkylen:stock-purchase-draft")).toBeNull();
  expect(session.getItem("klokkylen:operation:abc")).toBeNull();
  expect(local.getItem("other-app")).toBe("kept");
});

test("keeps drafts for the same account and removes them when another account signs in", () => {
  claimDeviceData("alice");
  local.setItem("klokkylen:stock-count-draft", "{}");
  claimDeviceData("alice");
  expect(local.getItem("klokkylen:stock-count-draft")).toBe("{}");
  claimDeviceData("bob");
  expect(local.getItem("klokkylen:stock-count-draft")).toBeNull();
  expect(local.getItem("klokkylen:device-account")).toBe("bob");
});

test("keeps the device's colour theme when drafts are cleared", () => {
  local.setItem(themeStorageKey, "dark");
  claimDeviceData("account-a");
  claimDeviceData("account-b");
  forgetDeviceData();
  expect(readThemeChoice()).toBe("dark");
  local.setItem(themeStorageKey, "sepia");
  expect(readThemeChoice()).toBe("system");
});
