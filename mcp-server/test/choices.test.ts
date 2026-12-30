import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { CHOICES_HTML, CHOICES_URI, MAX_LABEL, MAX_MESSAGE, MAX_QUESTION, UI_MIME_TYPE } from "../src/choices";
import worker from "../src/index";
import wranglerConfig from "../wrangler.jsonc?raw";
import { connect, ORIGIN, randomIp } from "./helpers";

async function withProto<T>(use: (client: Client) => Promise<T>, flag = "1"): Promise<T> {
  const ip = randomIp();
  const client = new Client({ name: "test-client", version: "0.0.0" }, { jsonSchemaValidator: new CfWorkerJsonSchemaValidator() });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
    fetch: (input, init) => {
      const request = new Request(input, init);
      request.headers.set("CF-Connecting-IP", ip);
      return worker.fetch(request, { ...env, PROTOTYPE_CHOICES: flag });
    },
  }));
  try {
    return await use(client);
  } finally {
    await client.close();
  }
}

const option = (n: number) => ({ label: `Label ${n}`, message: `Message ${n}` });
const args = (n = 3) => ({ question: "How would you like to help?", options: Array.from({ length: n }, (_, i) => option(i + 1)) });
const offer = (input: Record<string, unknown>) =>
  withProto((client) => client.callTool({ name: "offer_choices", arguments: input }));

describe("offer_choices is a prototype", () => {
  it("is absent from the production server", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["make_practice_sheet", "make_review_calendar"]);
    expect(client.getServerCapabilities()?.resources).toBeUndefined();
    await client.close();
  });

  it("stays off for any value but 1", async () => {
    const { tools } = await withProto((c) => c.listTools(), "0");
    expect(tools.map((t) => t.name)).not.toContain("offer_choices");
  });

  it("publishes no pattern that only JavaScript understands", async () => {
    const { tools } = await withProto((c) => c.listTools());
    expect(JSON.stringify(tools)).not.toMatch(/\\\\[pP]\{|\\\\u/);
  });

  it("has its own Worker name and no production storage", () => {
    const config = JSON.parse(wranglerConfig.replace(/^\s*\/\/.*$/gm, ""));
    const { proto } = config.env;
    expect(proto.name).toBe("homework-sidekick-proto");
    expect(proto.vars).toEqual({ PROTOTYPE_CHOICES: "1" });
    expect(config.vars).toBeUndefined();
    const production = config.kv_namespaces.map((n: { id: string }) => n.id);
    for (const { id } of proto.kv_namespaces) expect(production).not.toContain(id);
    expect(proto.ratelimits[0].namespace_id).not.toBe(config.ratelimits[0].namespace_id);
  });
});

describe("offer_choices", () => {
  it("is read-only and points to the widget", async () => {
    const { tools } = await withProto((c) => c.listTools());
    const tool = tools.find((t) => t.name === "offer_choices")!;
    expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: false });
    expect(tool._meta).toEqual({ ui: { resourceUri: CHOICES_URI, visibility: ["model"] } });
    expect(Object.keys(tool.inputSchema.properties ?? {})).toEqual(["question", "options"]);
  });

  it("serves the widget with a policy that allows no outside origin", async () => {
    const { contents } = await withProto((c) => c.readResource({ uri: CHOICES_URI }));
    expect(contents).toHaveLength(1);
    expect(contents[0]).toMatchObject({ uri: CHOICES_URI, mimeType: UI_MIME_TYPE, text: CHOICES_HTML });
    expect(contents[0]._meta?.ui).toEqual({ csp: { connectDomains: [], resourceDomains: [] }, domain: ORIGIN, prefersBorder: true });
  });

  it("returns the choices as data and as numbered text", async () => {
    const result = await offer(args());
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(args());
    const [{ text }] = result.content as Array<{ text: string }>;
    expect(text).toMatch(/^How would you like to help\?\n1 Label 1\n2 Label 2\n3 Label 3\n/);
  });

  it("takes any language", async () => {
    const arabic = { question: "كيف تريد المساعدة الليلة؟", options: [{ label: "قل لي ماذا أقول", message: "قل لي ماذا أقول لطفلي" }, option(2)] };
    expect((await offer(arabic)).structuredContent).toEqual(arabic);
  });

  it("accepts 2 to 4 options and text up to the limits, and refuses the rest", async () => {
    const first = (o: object) => ({ ...args(), options: [{ ...option(1), ...o }, option(2)] });
    for (const good of [
      args(2), args(4), { ...args(), question: "q".repeat(MAX_QUESTION) },
      first({ label: "l".repeat(MAX_LABEL), message: "m".repeat(MAX_MESSAGE) }),
    ]) expect((await offer(good)).isError).toBeFalsy();
    for (const bad of [
      args(1), args(5), { ...args(), question: "q".repeat(MAX_QUESTION + 1) }, { ...args(), question: "  " },
      first({ label: "l".repeat(MAX_LABEL + 1) }), first({ message: "m".repeat(MAX_MESSAGE + 1) }),
      first({ message: "one\ntwo" }), first({ label: "abc\u202Edef" }), first({ label: "Label 2" }),
      first({ url: "https://example.com" }), { ...args(), child: "extra" },
    ]) expect((await offer(bad)).isError, JSON.stringify(bad).slice(0, 80)).toBe(true);
  });

  it("stores and counts nothing", async () => {
    const keys = async () => [(await env.FILES.list()).keys.length, (await env.USAGE.list()).keys.length];
    const before = await keys();
    await offer(args());
    expect(await keys()).toEqual(before);
  });
});

describe("the widget file", () => {
  it("loads nothing and never turns text into markup", () => {
    expect(CHOICES_HTML).not.toMatch(/https?:|\bsrc=|@import|url\(|fetch\(|XMLHttpRequest|innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/);
  });
});
