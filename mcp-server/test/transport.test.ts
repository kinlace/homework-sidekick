import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { ORIGIN, workerFetch } from "./helpers";

const HTTP = ORIGIN.replace("https:", "http:");

describe("HTTPS only", () => {
  it("moves links to HTTPS and refuses tool calls over plain HTTP", async () => {
    const link = await worker.fetch(new Request(`${HTTP}/sheet/abc?x=1`), env);
    expect(link.status).toBe(308);
    expect(link.headers.get("location")).toBe(`${ORIGIN}/sheet/abc?x=1`);
    const call = await worker.fetch(new Request(`${HTTP}/mcp`, { method: "POST", body: "{}" }), env);
    expect(call.status).toBe(403);
  });

  it("tells browsers to stay on HTTPS", async () => {
    expect((await workerFetch(`${ORIGIN}/koe`)).headers.get("strict-transport-security")).toBe("max-age=31536000");
  });

  it("still works over HTTP on this machine, for wrangler dev", async () => {
    expect((await worker.fetch(new Request("http://localhost:8787/koe"), env)).status).toBe(200);
  });
});

describe("errors", () => {
  it("answers 404 for a key that can't be a file", async () => {
    for (const path of ["/sheet/", "/calendar/", "/koe/"]) {
      expect((await workerFetch(`${ORIGIN}${path}${"a".repeat(600)}`)).status).toBe(404);
    }
  });

  it("logs a fixed text, not the error, when something breaks", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const FILES = { get: async () => { throw new Error("secret content"); } } as unknown as KVNamespace;
    const res = await worker.fetch(new Request(`${ORIGIN}/sheet/${"a".repeat(32)}`), { ...env, FILES });
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("secret");
    expect(log.mock.calls).toEqual([["unhandled error"]]);
    log.mockRestore();
  });
});
