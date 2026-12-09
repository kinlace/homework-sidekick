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
