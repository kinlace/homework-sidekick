import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import worker from "../src/index";
import { ORIGIN, workerFetch } from "./helpers";

const PATH = "/.well-known/openai-apps-challenge";

describe("OpenAI domain verification", () => {
  it("is not found while no token is set", async () => {
    const res = await workerFetch(`${ORIGIN}${PATH}`);
    expect(res.status).toBe(404);
  });

  it("serves the token as plain text once it is set", async () => {
    const res = await worker.fetch(new Request(`${ORIGIN}${PATH}`), { ...env, OPENAI_APPS_CHALLENGE: "abc123\n" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await res.text()).toBe("abc123");
  });
});

describe("Muse host verification", () => {
  const MUSE_PATH = "/.well-known/muse-challenge/";
  const museEnv = { ...env, MUSE_CHALLENGE: "abc123\n" };

  it("is not found while no token is set", async () => {
    expect((await workerFetch(`${ORIGIN}${MUSE_PATH}abc123`)).status).toBe(404);
    expect((await workerFetch(`${ORIGIN}${MUSE_PATH}`)).status).toBe(404);
  });

  it("serves the file only at the token's own path", async () => {
    const res = await worker.fetch(new Request(`${ORIGIN}${MUSE_PATH}abc123`), museEnv);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await res.text()).toBe("muse-challenge=abc123");
    expect((await worker.fetch(new Request(`${ORIGIN}${MUSE_PATH}other`), museEnv)).status).toBe(404);
  });
});
