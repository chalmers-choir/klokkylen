/** Drafts and retry keys Klokkylen keeps in the browser all use this key prefix. */
const prefix = "klokkylen:";
const ownerKey = `${prefix}device-account`;

function storages() {
  const found: Storage[] = [];
  for (const read of [() => globalThis.localStorage, () => globalThis.sessionStorage]) {
    try {
      const storage = read();
      if (storage) found.push(storage);
    } catch {
      // The browser refuses storage, so nothing was kept there.
    }
  }
  return found;
}

/** Removes every draft and retry key, such as an unsaved Inköp, so the next person on the device can't see them. */
export function forgetDeviceData() {
  for (const storage of storages()) {
    try {
      const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
      for (const key of keys) if (key?.startsWith(prefix)) storage.removeItem(key);
    } catch {
      // Nothing more can be removed.
    }
  }
}

/**
 * Keeps device data for the account that wrote it. When another account signs in on the same device, the previous
 * account's drafts are removed first. A signed-out device keeps them, so the same member can sign back in and continue.
 */
export function claimDeviceData(accountId: string) {
  try {
    const owner = globalThis.localStorage.getItem(ownerKey);
    if (owner && owner !== accountId) forgetDeviceData();
    globalThis.localStorage.setItem(ownerKey, accountId);
  } catch {
    // Without storage there are no drafts to protect.
  }
}
