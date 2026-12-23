/**
 * Limits on the public /mcp address, so it can't be abused or run up costs.
 *
 * - Body size: a real sheet or calendar request is a few kB. 64 KiB is over ten times that.
 * - Items per call: at most 30 problems or 30 cards (MAX_PROBLEMS, MAX_CARDS).
 * - Answer page link: MAX_PAGE_DATA_CHARS of packed exam in the URL. A 12-question exam is about 2,000.
 * - Rate: the RATE_LIMITER binding in wrangler.jsonc, 60 requests a minute per client IP.
 *   One tool call from a new client is about 3 requests (initialize, initialized, call).
 *   The IP is passed to the limiter as its key and nowhere else: not stored, not logged.
 */
export const MAX_BODY_BYTES = 64 * 1024;
/** Files are deleted by KV itself 24 hours after they are written. */
export const FILE_TTL_SECONDS = 86_400;
/** Items per call. A day's homework needs far fewer; the rest is headroom. */
export const MAX_CARDS = 30;
export const MAX_PROBLEMS = 30;
/**
 * The packed exam in an answer page link. With the address and the review part (question
 * numbers, day, round) the whole link stays under 8 KB, which browsers, chat apps and
 * calendar apps still take.
 */
export const MAX_PAGE_DATA_CHARS = 7_800;
export const RATE_LIMIT = 60;
export const RATE_PERIOD_SECONDS = 60;

export function jsonRpcError(status: number, message: string, headers: Record<string, string> = {}): Response {
  return Response.json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }, { status, headers });
}

export const tooLarge = () =>
  jsonRpcError(
    413,
    `Request too large: the limit is ${MAX_BODY_BYTES / 1024} KiB per call. ` +
      "Send fewer problems or cards, or shorter text, and split the rest into a second call.",
  );

export const rateLimited = () =>
  jsonRpcError(
    429,
    `Too many requests from this address: at most ${RATE_LIMIT} a minute. ` +
      "Wait a minute, then call the tool again. Do not retry in a loop.",
    { "Retry-After": String(RATE_PERIOD_SECONDS) },
  );

/** Reads the body as text, or returns null once it passes MAX_BODY_BYTES (declared or streamed). */
export async function readCappedBody(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get("Content-Length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

/** True if this client may go on. The IP is used only as the limiter key. */
export async function allowed(request: Request, limiter: RateLimit): Promise<boolean> {
  const key = request.headers.get("CF-Connecting-IP") ?? "no-ip";
  const { success } = await limiter.limit({ key });
  return success;
}
