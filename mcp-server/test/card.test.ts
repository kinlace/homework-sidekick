import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { CARD_HTML, CARD_URI, LIMITS, UI_MIME_TYPE } from "../src/card";
import worker from "../src/index";
import wranglerConfig from "../wrangler.jsonc?raw";
import { connect, ORIGIN, randomIp } from "./helpers";

const CHATGPT = "openai-mcp/1.0.0";

async function withApp<T>(use: (client: Client) => Promise<T>, userAgent = CHATGPT): Promise<T> {
  const ip = randomIp();
  const client = new Client({ name: "test-client", version: "0.0.0" }, { jsonSchemaValidator: new CfWorkerJsonSchemaValidator() });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
    fetch: (input, init) => {
      const request = new Request(input, init);
      request.headers.set("CF-Connecting-IP", ip);
      request.headers.set("User-Agent", userAgent);
      return worker.fetch(request, env);
    },
  }));
  try {
    return await use(client);
  } finally {
    await client.close();
  }
}

const option = (n: number) => ({ label: `Label ${n}`, message: `Message ${n}` });
const row = { icon: "🍚", label: "At dinner", text: "Ask: *jäljellä*?\nGood answer: left over" };
const practice = { url: `${ORIGIN}/koe/Abc_12-x`, label: "Forward (open within 24 hours)", text: "Three small problems", copy_label: "Copy", open_label: "Look" };
const args = (n = 3) => ({
  title: "Tonight's card", rows: [row], practice,
  question: "How would you like to help?", options: Array.from({ length: n }, (_, i) => option(i + 1)),
});
const show = (input: Record<string, unknown>) =>
  withApp((client) => client.callTool({ name: "show_tutoring_card", arguments: input }));

describe("who gets show_tutoring_card", () => {
  it("is absent in apps that may not draw it", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["make_practice_sheet", "make_review_calendar"]);
    expect(client.getServerCapabilities()?.resources).toBeUndefined();
    await client.close();
    for (const agent of ["Claude-User", "python-httpx/0.28 openai-mcp/1.0.0", ""]) {
      const listed = await withApp((c) => c.listTools(), agent);
      expect(listed.tools.map((t) => t.name)).not.toContain("show_tutoring_card");
    }
  });

  it("is there in ChatGPT, next to the other two", async () => {
    const { tools } = await withApp((c) => c.listTools());
    expect(tools.map((t) => t.name).sort()).toEqual(["make_practice_sheet", "make_review_calendar", "show_tutoring_card"]);
  });

  it("changes nothing in the other tools' answers, which older plugin versions still use", async () => {
    const sheet = { language: "en", problems: [{ text: "Sinulla on 30 euroa. Ostat pallon, 12 euroa. Paljonko on jäljellä?", answer: "18 euroa" }] };
    const note = async (agent: string) => {
      const result = await withApp((c) => c.callTool({ name: "make_practice_sheet", arguments: sheet }), agent);
      return (result.content as Array<{ text: string }>)[0].text.replace(/\/(sheet|koe)\/[\w-]+/g, "/$1/KEY");
    };
    expect(await note(CHATGPT)).toBe(await note("Claude-User"));
  });

  it("gets a new address when the widget changes, because ChatGPT caches it by address", async () => {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(CARD_HTML));
    const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    // Changed the widget? Once a version is released, raise the number in CARD_URI, then update both here.
    expect([CARD_URI, hash]).toEqual(["ui://homework-sidekick/card-v1.html", "a5f8608a1e9c8acf41e4ce8f81d53b4e34785b7a9390fd280a7673df49da34e8"]);
  });

  it("publishes no pattern that only JavaScript understands", async () => {
    const { tools } = await withApp((c) => c.listTools());
    expect(JSON.stringify(tools)).not.toMatch(/\\\\[pP]\{|\\\\u/);
  });

  it("the test Worker has its own name and no production storage", () => {
    const config = JSON.parse(wranglerConfig.replace(/^\s*\/\/.*$/gm, ""));
    const { proto } = config.env;
    expect(proto.name).toBe("homework-sidekick-proto");
    const production = config.kv_namespaces.map((n: { id: string }) => n.id);
    for (const { id } of proto.kv_namespaces) expect(production).not.toContain(id);
    expect(proto.ratelimits[0].namespace_id).not.toBe(config.ratelimits[0].namespace_id);
  });
});

describe("show_tutoring_card", () => {
  it("is read-only and points to the widget", async () => {
    const { tools } = await withApp((c) => c.listTools());
    const tool = tools.find((t) => t.name === "show_tutoring_card")!;
    expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: false });
    expect(tool._meta).toEqual({ ui: { resourceUri: CARD_URI, visibility: ["model"] } });
    expect(tool.inputSchema.required).toEqual(["title", "rows"]);
  });

  it("serves the widget with a policy that allows no outside origin", async () => {
    const { contents } = await withApp((c) => c.readResource({ uri: CARD_URI }));
    expect(contents).toHaveLength(1);
    expect(contents[0]).toMatchObject({ uri: CARD_URI, mimeType: UI_MIME_TYPE, text: CARD_HTML });
    expect(contents[0]._meta?.ui).toEqual({
      csp: { connectDomains: [], resourceDomains: [] }, permissions: { clipboardWrite: {} }, domain: ORIGIN, prefersBorder: true,
    });
  });

  it("returns the card as data and as text", async () => {
    const result = await show(args());
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(args());
    const [{ text }] = result.content as Array<{ text: string }>;
    expect(text.split("\n\n(For")[0]).toBe(
      `Tonight's card\n🍚 At dinner: ${row.text}\n👉 ${practice.label}: ${practice.text} ${practice.url}\n\nHow would you like to help?\n1 Label 1\n2 Label 2\n3 Label 3`,
    );
  });

  it("asks for the rest of the reply, and to wait only when there are choices", async () => {
    const note = async (input: Record<string, unknown>) => ((await show(input)).content as Array<{ text: string }>)[0].text.split("(For")[1];
    const { question: _q, options: _o, ...plain } = args();
    expect(await note(args())).toMatch(/table of mistakes.*Do not start on any choice/);
    expect(await note(plain)).toMatch(/table of mistakes.*known to prefer/);
    expect(await note(args())).toContain("no child's name");
  });

  it("works in any language, and without practice or choices", async () => {
    const arabic = { title: "بطاقة الليلة", rows: [{ label: "على العشاء", text: "اسأل: ما معنى *jäljellä*؟" }] };
    expect((await show(arabic)).structuredContent).toEqual(arabic);
  });

  it("accepts text up to the limits, and refuses the rest", async () => {
    const first = (o: object) => ({ ...args(), options: [{ ...option(1), ...o }, option(2)] });
    const { question: _q, ...noQuestion } = args();
    const { options: _o, ...noOptions } = args();
    for (const good of [
      args(2), args(4), { ...args(), rows: Array(LIMITS.rows).fill({ ...row, text: "t".repeat(LIMITS.text) }) },
      first({ label: "l".repeat(LIMITS.option), message: "m".repeat(LIMITS.message) }),
    ]) expect((await show(good)).isError).toBeFalsy();
    for (const bad of [
      args(1), args(5), noQuestion, noOptions, { ...args(), title: " " }, { ...args(), rows: [] },
      { ...args(), rows: Array(LIMITS.rows + 1).fill(row) }, { ...args(), rows: [{ ...row, text: "t".repeat(LIMITS.text + 1) }] },
      { ...args(), rows: [{ ...row, text: "abc\u202Edef" }] },
      first({ label: "l".repeat(LIMITS.option + 1) }), first({ message: "one\ntwo" }), first({ label: "Label 2" }),
      first({ url: "https://example.com" }), { ...args(), child: "extra" },
    ]) expect((await show(bad)).isError, JSON.stringify(bad).slice(0, 80)).toBe(true);
  });

  it("takes only this server's own practice links", async () => {
    for (const url of ["https://example.com/koe/abc", `${ORIGIN}.example.com/koe/abc`, `${ORIGIN}/koe/`, `${ORIGIN}/koe/a/../b`, `${ORIGIN}/koe/a#x`, "javascript:alert(1)"]) {
      expect((await show({ ...args(), practice: { ...practice, url } })).isError, url).toBe(true);
    }
  });

  it("stores and counts nothing", async () => {
    const keys = async () => [(await env.FILES.list()).keys.length, (await env.USAGE.list()).keys.length];
    const before = await keys();
    await show(args());
    expect(await keys()).toEqual(before);
  });
});

describe("the widget file", () => {
  it("loads nothing and never turns text into markup", () => {
    expect(CARD_HTML).not.toMatch(/https?:\/\/|\bsrc=|@import|url\(|fetch\(|XMLHttpRequest|innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/);
  });
});
