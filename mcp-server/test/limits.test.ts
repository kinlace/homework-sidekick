import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { helsinkiToday } from "../src/calendar";
import { MAX_BODY_BYTES, MAX_CARDS, MAX_PROBLEMS, RATE_LIMIT } from "../src/limits";
import { usageKey } from "../src/usage";
import sample from "./fixtures/sheets/sample-sheet.json";
import { connect, fetchFrom, makeCalendar, makeSheet, ORIGIN, randomIp } from "./helpers";

const cards = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ topic: `topic ${i + 1}`, ask: `question ${i + 1}`, key: `answer ${i + 1}` }));

const toolCall = (args: Record<string, unknown>) =>
  JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "make_review_calendar", arguments: { language: "zh", ...args } } });

const post = (ip: string, body: BodyInit, headers: Record<string, string> = {}) =>
  fetchFrom(ip)(`${ORIGIN}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
    body,
  });

async function count(tool: "make_practice_sheet" | "make_review_calendar"): Promise<number> {
  return Number((await env.USAGE.get(usageKey(helsinkiToday(), tool))) ?? 0);
}

describe("request size cap", () => {
  it("refuses a body over the cap with a clear 413 before reading it", async () => {
    const big = toolCall({ cards: [{ topic: "x".repeat(MAX_BODY_BYTES), ask: "a", key: "k" }] });
    const res = await post(randomIp(), big);
    expect(res.status).toBe(413);
    const { error } = (await res.json()) as { error: { message: string } };
    expect(error.message).toMatch(/Request too large: the limit is 64 KiB per call/);
    expect(error.message).toMatch(/split the rest into a second call/);
  });

  it("refuses an oversize body sent without Content-Length (streamed)", async () => {
    const chunk = new TextEncoder().encode(" ".repeat(16 * 1024));
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent++ < 5) controller.enqueue(chunk);
        else controller.close();
      },
    });
    const res = await post(randomIp(), stream);
    expect(res.status).toBe(413);
  });

  it("refuses an oversize tool call made through an MCP client", async () => {
    const client = await connect();
    try {
      const call = client.callTool({
        name: "make_review_calendar",
        arguments: { language: "zh", cards: [{ topic: "ä".repeat(MAX_BODY_BYTES / 2), ask: "a", key: "k" }] },
      });
      await expect(call).rejects.toThrow(/HTTP 413|Request too large/);
    } finally {
      await client.close();
    }
  });

  it("accepts a normal call well under the cap", async () => {
    const res = await post(randomIp(), toolCall({ cards: cards(3), start: "2026-12-02" }));
    expect(res.status).toBe(200);
  });
});

describe("items per call", () => {
  it(`refuses more than ${MAX_CARDS} cards and says what to do`, async () => {
    const result = await makeCalendar({ cards: cards(MAX_CARDS + 1) });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain(`Too many cards: at most ${MAX_CARDS} per call. Send the rest in a second call.`);
    expect((await makeCalendar({ cards: cards(MAX_CARDS), start: "2026-12-02" })).isError).toBeFalsy();
  });

  it(`refuses more than ${MAX_PROBLEMS} problems and says what to do`, async () => {
    const problems = Array.from({ length: MAX_PROBLEMS + 1 }, (_, i) => ({ text: `Laske ${i} + 1`, answer: `${i + 1}` }));
    const result = await makeSheet({ ...sample, problems });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain(`Too many problems: at most ${MAX_PROBLEMS} per call. Make a second sheet for the rest.`);
    expect((await makeSheet({ ...sample, problems: problems.slice(0, MAX_PROBLEMS) })).isError).toBeFalsy();
  });
});

describe("rate limit per client", () => {
  it(`refuses requests past ${RATE_LIMIT} a minute from one address, and not from another`, async () => {
    // The local limiter counts per clock minute, so start early enough in one to finish inside it.
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 20_000) await new Promise((done) => setTimeout(done, left + 100));
    const ip = randomIp();
    const body = toolCall({ cards: cards(1), start: "2026-12-02" });
    const statuses: number[] = [];
    for (let i = 0; i < RATE_LIMIT; i++) statuses.push((await post(ip, body)).status);
    expect(statuses.every((s) => s === 200)).toBe(true);

    const refused = await post(ip, body);
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("60");
    const { error } = (await refused.json()) as { error: { message: string } };
    expect(error.message).toMatch(/Too many requests from this address: at most 60 a minute/);
    expect(error.message).toMatch(/Wait a minute/);

    // An MCP client on the same address is refused too, with the message the agent can act on.
    const client = connect(ip);
    await expect(client).rejects.toThrow(/HTTP 429|Too many requests/);

    // Another family is not affected.
    expect((await post(randomIp(), body)).status).toBe(200);
  }, 40_000);

  it("does not store or count the client address anywhere", async () => {
    const ip = "10.99.88.77";
    await post(ip, toolCall({ cards: cards(1), start: "2026-12-02" }));
    for (const ns of [env.USAGE, env.FILES]) {
      const { keys } = await ns.list();
      for (const k of keys) {
        expect(k.name).not.toContain(ip);
        expect(await ns.get(k.name)).not.toContain(ip);
      }
    }
  });
});

describe("call counts per tool per day", () => {
  it("counts each tool's calls under today's Helsinki date, with no inputs", async () => {
    const before = { sheet: await count("make_practice_sheet"), calendar: await count("make_review_calendar") };
    const secret = "Liisa Virtanen 4B";
    await makeCalendar({ cards: [{ topic: secret, ask: secret, key: secret }], start: "2026-12-02" });
    await makeCalendar({ cards: cards(2), start: "2026-12-02" });
    await makeSheet({ ...sample, title: secret });

    expect(await count("make_review_calendar")).toBe(before.calendar + 2);
    expect(await count("make_practice_sheet")).toBe(before.sheet + 1);

    const { keys } = await env.USAGE.list();
    expect(keys.map((k) => k.name).sort()).toEqual([
      `calls:${helsinkiToday()}:make_practice_sheet`,
      `calls:${helsinkiToday()}:make_review_calendar`,
    ]);
    for (const k of keys) {
      const value = await env.USAGE.get(k.name);
      expect(value).toMatch(/^\d+$/); // a number, nothing from the call
      expect(k.metadata).toEqual({ count: Number(value) });
    }
  });

  it("does not count refused calls", async () => {
    const before = await count("make_review_calendar");
    await makeCalendar({ cards: cards(MAX_CARDS + 1) });
    await makeCalendar({ cards: cards(1), start: "2026-02-30" });
    expect(await count("make_review_calendar")).toBe(before);
  });
});
