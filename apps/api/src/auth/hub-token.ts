import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { log } from "../log";

export function sealHubToken(key: Buffer, token: string, sessionDigest: string) {
  const nonce = Uint8Array.from(randomBytes(12));
  const cipher = createCipheriv("aes-256-gcm", Uint8Array.from(key), nonce);
  cipher.setAAD(new TextEncoder().encode(sessionDigest));
  const encrypted = Buffer.concat([Uint8Array.from(cipher.update(token, "utf8")), Uint8Array.from(cipher.final())]);
  return Buffer.concat([nonce, Uint8Array.from(cipher.getAuthTag()), Uint8Array.from(encrypted)]).toString("base64");
}

export function openHubToken(key: Buffer, sealed: string, sessionDigest: string) {
  try {
    const bytes = Uint8Array.from(Buffer.from(sealed, "base64"));
    if (bytes.length <= 28) return undefined;
    const decipher = createDecipheriv("aes-256-gcm", Uint8Array.from(key), bytes.subarray(0, 12));
    decipher.setAAD(new TextEncoder().encode(sessionDigest));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([Uint8Array.from(decipher.update(bytes.subarray(28))), Uint8Array.from(decipher.final())]).toString("utf8");
  } catch (error) {
    // A rotated key or unreadable token ends the session.
    log.warn("auth.hub_token_unreadable", { err: error });
    return undefined;
  }
}
