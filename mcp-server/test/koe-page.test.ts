import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { examPayload, PAGE_HTML } from "../src/koe-page";
import { MAX_PAGE_DATA_CHARS } from "../src/limits";
import type { Sheet } from "../src/sheet";
import hostile from "./fixtures/sheets/koe-hostile.json";
import koeSv from "./fixtures/sheets/koe-sv.json";
import koeZh from "./fixtures/sheets/koe-zh.json";
import sample from "./fixtures/sheets/sample-sheet.json";
import { connect, makeSheet, ORIGIN, workerFetch } from "./helpers";

const sheets = import.meta.glob<Record<string, unknown>>("./fixtures/sheets/*.json", { eager: true, import: "default" });
const pages = import.meta.glob<string>("./fixtures/pages/*.json", { eager: true, query: "?raw", import: "default" });

const open = (url: string) => workerFetch(url, { redirect: "manual" });

/** Follows the short link the way a browser does and unpacks the exam from the fragment. */
async function examBehind(shortLink: string): Promise<{ location: URL; json: string }> {
  const res = await open(shortLink);
  expect(res.status).toBe(302);
  const location = new URL(res.headers.get("location")!);
  const packed = /^#d=z([A-Za-z0-9_-]+)$/.exec(location.hash)![1];
  const bytes = Uint8Array.from(atob(packed.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
  const json = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
  return { location, json };
}

/** Deterministic text that does not compress well. */
function noise(n: number, seed: number): string {
  let s = "";
  for (let x = seed; s.length < n; ) s += String.fromCharCode(97 + ((x = (x * 48271) % 2147483647) % 26));
  return s;
}

describe("answer page data, parity with make_worksheet.py --page", () => {
  it("has a page for every sheet that is not refused", () => {
    expect(Object.keys(pages).length).toBeGreaterThanOrEqual(12);
  });
  for (const path of Object.keys(pages)) {
    const name = path.replace("./fixtures/pages/", "");
    it(name, async () => {
      const sheet = sheets[`./fixtures/sheets/${name}`];
      expect(examPayload(sheet as unknown as Sheet)).toBe(pages[path]);
      const result = await makeSheet(sheet);
      expect((await examBehind(result.structuredContent!.answer_page_url!)).json).toBe(pages[path]);
    });
  }
});

describe("the answer page link", () => {
  it("comes with a mock exam, next to the printable link, and the text says which is for the child", async () => {
    const result = await makeSheet(koeZh);
    const out = result.structuredContent!;
    expect(out.url).toMatch(new RegExp(`^${ORIGIN}/sheet/[A-Za-z0-9_-]{32}$`));
    expect(out.answer_page_url).toMatch(new RegExp(`^${ORIGIN}/koe/[A-Za-z0-9_-]{32}$`));
    const text = result.content[0].text;
    expect(text).toContain(`Printable exam (works for 24 hours): ${out.url}`);
    expect(text).toContain(`Answer page for the child: ${out.answer_page_url}`);
    expect(text).toContain("opened within 24 hours");
    // The two links are separate secrets: the child's link does not lead to the answer key sheet.
    expect(out.url.split("/").pop()).not.toBe(out.answer_page_url!.split("/").pop());
  });

  it("redirects to the static page with the exam only in the fragment, and is not cached or indexed", async () => {
    const link = (await makeSheet(koeZh)).structuredContent!.answer_page_url!;
    const res = await open(link);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await res.text()).toBe("");
    const { location } = await examBehind(link);
    expect(location.origin + location.pathname + location.search).toBe(`${ORIGIN}/koe`);
    expect(location.href.length).toBeLessThan(8_000);
  });

  it("comes with everyday practice too, marked as practice and without points", async () => {
    const result = await makeSheet(sample);
    const out = result.structuredContent!;
    expect(result.content[0].text).toContain(`Printable sheet (works for 24 hours): ${out.url}`);
    expect(result.content[0].text).toContain(`Answer page for the child: ${out.answer_page_url}`);
    const { json } = await examBehind(out.answer_page_url!);
    const exam = JSON.parse(json);
    expect(exam.m).toBe(1);
    expect(exam.p).toHaveLength(3);
    // Points and work lines are not for everyday practice, and the trap answer is for the parent only.
    for (const p of exam.p) expect([p.p, p.w, p.b]).toEqual([1, 1, undefined]);
    for (const p of sample.problems as { trap_note?: string }[]) if (p.trap_note) expect(json).not.toContain(p.trap_note);
    expect(JSON.parse((await examBehind((await makeSheet(koeZh)).structuredContent!.answer_page_url!)).json)).not.toHaveProperty("m");
  });

  it("ends everyday practice, not the mock exam, with the checks for the reply", async () => {
    const practice = (await makeSheet(sample)).content[0].text;
    for (const part of ["left blank", "wrong unit", "no unit printed", "right unit for each blank", "handwriting", "no child's name"]) expect(practice).toContain(part);
    expect((await makeSheet(koeZh)).content[0].text).not.toContain("check your reply");
  });

  it("stores the packed exam for 24 hours, then says in three languages that the link has expired", async () => {
    const before = Math.floor(Date.now() / 1000);
    const link = (await makeSheet(koeZh)).structuredContent!.answer_page_url!;
    const key = link.split("/koe/")[1];
    const listed = (await env.FILES.list()).keys.find((k) => k.name === key);
    expect(listed?.expiration).toBeGreaterThanOrEqual(before + 86_400);
    expect(listed?.expiration).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 86_401);
    await env.FILES.delete(key);
    const res = await open(link);
    expect(res.status).toBe(404);
    const text = await res.text();
    for (const line of ["Pyydä aikuiselta uusi linkki", "Be en vuxen om en ny länk", "Ask an adult for a new link", 'name="viewport"']) expect(text).toContain(line);
    expect(text).not.toContain("<script");
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    expect(res.headers.get("content-security-policy")).toMatch(/^default-src 'none'; style-src 'unsafe-inline';/);
    expect(res.headers.get("content-security-policy")).not.toContain("script-src");
    expect((await open(`${ORIGIN}/koe/`)).status).toBe(404);
  });

  it("never puts another kind of stored file in a redirect, nor serves a packed exam as another file", async () => {
    const out = (await makeSheet(hostile)).structuredContent!;
    expect((await open(out.url.replace("/sheet/", "/koe/"))).status).toBe(404);
    for (const path of ["/sheet/", "/calendar/"]) {
      expect((await open(out.answer_page_url!.replace("/koe/", path))).status).toBe(404);
    }
  });

  it("carries the school's language and leaves the trap and the parent's subtitle out", async () => {
    const sv = JSON.parse((await examBehind((await makeSheet(koeSv)).structuredContent!.answer_page_url!)).json);
    expect([sv.s, sv.l, sv.k]).toEqual(["sv", "en", ["Läs hela uppgiften innan du svarar"]]);
    const link = (await makeSheet({ mode: "koe", subtitle: "SUBTITLE", problems: [{ text: "3 + 4", answer: "7", trap: "TRAP", trap_note: "NOTE" }] })).structuredContent!.answer_page_url!;
    expect((await examBehind(link)).json).toBe('{"s":"fi","l":"zh","p":[{"q":"3 + 4","a":"7","p":1,"w":2}]}');
  });
});

describe("answer page size cap", () => {
  const exam = (chars: number) => ({
    mode: "koe",
    problems: Array.from({ length: 30 }, (_, i) => ({ text: noise(chars, i + 1), answer: noise(chars, i + 100) })),
  });

  it("leaves the page out with a note when the exam does not fit, and still returns the printable exam", async () => {
    const result = await makeSheet(exam(480));
    expect(result.isError).toBeFalsy();
    const out = result.structuredContent!;
    expect(out).not.toHaveProperty("answer_page_url");
    expect(result.content[0].text).toMatch(/No answer page for the child: this exam is too long to fit in a link/);
    expect(result.content[0].text).toContain(`at most ${MAX_PAGE_DATA_CHARS}`);
    expect(result.content[0].text).toMatch(/fewer questions or shorter answers/);
    expect((await workerFetch(out.url)).status).toBe(200);
  });

  it("keeps the longest link under 8 KB, with the review part added", async () => {
    let longest = 0;
    for (let chars = 100; chars <= 180; chars += 4) {
      const link = (await makeSheet(exam(chars))).structuredContent!.answer_page_url;
      if (!link) break;
      longest = Math.max(longest, (await examBehind(link)).location.href.length);
    }
    expect(longest).toBeGreaterThan(7_000);
    const review = `&kertaus=${Array.from({ length: 30 }, (_, i) => i + 1).join("-")}&t=20261226&r=100`;
    expect(MAX_PAGE_DATA_CHARS + "https://homework-sidekick-mcp.parentrecap.workers.dev/koe#d=".length + review.length).toBeLessThan(8_192);
  });
});

describe("GET /koe", () => {
  it("serves the shared template with a policy that allows only its own script", async () => {
    const res = await workerFetch(`${ORIGIN}/koe`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    const html = await res.text();
    expect(html).toBe(PAGE_HTML);
    expect(html.match(/<script/g)).toHaveLength(1);

    const csp = res.headers.get("content-security-policy")!;
    const script = html.slice(html.indexOf("<script>") + 8, html.indexOf("</script>"));
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(script)));
    expect(csp).toContain(`script-src 'sha256-${btoa(String.fromCharCode(...digest))}';`);
    expect(csp).toMatch(/^default-src 'none';/);
    expect(csp).not.toMatch(/connect-src|https?:|script-src[^;]*unsafe/);
  });

  it("is static: nothing on it comes from the request", async () => {
    const a = await (await workerFetch(`${ORIGIN}/koe?d=<script>alert(1)</script>`)).text();
    expect(a).toBe(PAGE_HTML);
  });

  it("makes no network calls and never writes markup", () => {
    expect(PAGE_HTML).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\b|new Function|\bimport\s*\(/);
    // The one address in the page: the Google Calendar link, opened only when tapped.
    expect(PAGE_HTML.match(/https?:\/\/[^"'\s]*/g)).toEqual(["https://calendar.google.com/calendar/render?action=TEMPLATE&text="]);
  });
});

describe("tool listing", () => {
  it("declares answer_page_url as optional and says who gets it", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    await client.close();
    const tool = tools.find((t) => t.name === "make_practice_sheet")!;
    expect(tool.outputSchema!.required).toEqual(["url", "summary", "problems", "expiresAt"]);
    expect(tool.outputSchema!.properties).toHaveProperty("answer_page_url");
    expect(tool.description).toMatch(/answer_page_url: the web page for the child, the main link/);
  });
});
