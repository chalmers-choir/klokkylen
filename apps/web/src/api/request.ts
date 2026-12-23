import * as z from "zod";
import { client } from "./generated/client.gen";
import type { ErrorBody } from "./generated/types.gen";

const accessMessages = {
  SIGN_IN_REQUIRED: "Logga in med CSK Hub igen.",
  ADMIN_REQUIRED: "Bara Klokkylens administratörer kan göra det här.",
  HUB_RENEWAL_REQUIRED: "Din CSK Hub-inloggning har gått ut. Förnya den för att fortsätta.",
} as const;
type AccessCode = keyof typeof accessMessages;

const accessListeners = new Set<(code: AccessCode) => void>();
let activeRequests = new AbortController();

export function subscribeToAccessRefusals(listener: (code: AccessCode) => void) {
  accessListeners.add(listener);
  return () => {
    accessListeners.delete(listener);
  };
}

export function cancelPrivateRequests() {
  activeRequests.abort();
  activeRequests = new AbortController();
}

function isAccessCode(code: unknown): code is AccessCode {
  return typeof code === "string" && Object.hasOwn(accessMessages, code);
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

/** An HTTP error reply, before it is worded for the reader. */
class Refusal {
  constructor(
    readonly status: number,
    readonly body: ErrorBody,
  ) {}
}

// Zod otherwise tries to compile its validators with eval, which our Content-Security-Policy blocks and reports.
z.config({ jitless: true });

// parseAs makes a reply that isn't JSON, such as a proxy's error page, fail instead of passing as text.
client.setConfig({ baseUrl: globalThis.location?.origin ?? "http://localhost", cache: "no-store", parseAs: "json" });
client.interceptors.error.use((error, response) =>
  response && !response.ok ? new Refusal(response.status, error && typeof error === "object" ? error : {}) : error,
);

export type Failures = {
  /** Shown when nothing more specific applies. */
  fallback: string;
  /** Shown when the reply doesn't follow the contract. Defaults to `fallback`. */
  invalid?: string;
  /** Wording by error code. With it, other errors show `fallback` instead of the API's own message. */
  messages?: Readonly<Record<string, string>>;
};

type CallOptions = { signal: AbortSignal; throwOnError: true };

/**
 * Runs a generated client call for signed-in work: it stops when the member's access changes, and its errors are
 * worded for the reader. The generated client validates the reply.
 */
export async function apiRequest<T>(
  call: (options: CallOptions) => Promise<{ data: T }>,
  failures: string | Failures,
  querySignal?: AbortSignal,
): Promise<T> {
  const signal = querySignal ? AbortSignal.any([querySignal, activeRequests.signal]) : activeRequests.signal;
  try {
    const { data } = await call({ signal, throwOnError: true });
    signal.throwIfAborted();
    return data;
  } catch (error) {
    signal.throwIfAborted();
    throw readableError(error, typeof failures === "string" ? { fallback: failures } : failures);
  }
}

function readableError(error: unknown, { fallback, invalid = fallback, messages }: Failures) {
  if (error instanceof Refusal) {
    const { code, error: message } = error.body;
    if (isAccessCode(code)) {
      for (const listener of accessListeners) listener(code);
      return new ApiError(accessMessages[code], error.status, code);
    }
    const own = messages ? messages[code ?? ""] : message;
    return new ApiError(own ?? fallback, error.status, code);
  }
  if (isInvalidReply(error)) return new ApiError(invalid, 502, "INVALID_RESPONSE");
  // fetch reports a lost connection as a TypeError in the browser's own words.
  if (error instanceof TypeError) return new Error(fallback, { cause: error });
  return error;
}

export function isInvalidReply(error: unknown) {
  return error instanceof z.ZodError || error instanceof SyntaxError;
}
