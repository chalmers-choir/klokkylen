import type { RequestError } from "./http-input";

export async function validateImage(
  bytes: Uint8Array,
  type: string,
  limits: { maxBytes: number; maxPixels: number; maxEdge?: number },
  invalid: RequestError,
) {
  if (!bytes.length || bytes.length > limits.maxBytes) throw invalid;
  try {
    const image = new Bun.Image(bytes, { maxPixels: limits.maxPixels });
    const { format, width, height } = await image.metadata();
    if ("image/" + format !== type || (limits.maxEdge && Math.max(width, height) > limits.maxEdge)) throw invalid;
    await image.resize(1, 1).png().bytes();
  } catch {
    throw invalid;
  }
}

export function imageResponse(bytes: Uint8Array, contentType: string) {
  return new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": contentType, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" },
  });
}
