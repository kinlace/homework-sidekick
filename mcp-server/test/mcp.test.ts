import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { helsinkiToday } from "../src/calendar";
import { connect, events, makeCalendar, ORIGIN, workerFetch } from "./helpers";

const cards = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ topic: `topic ${i + 1}`, ask: `question ${i + 1}`, key: `answer ${i + 1}` }));

async function fetchCalendar(url: string) {
  const res = await workerFetch(url);
  expect(res.status).toBe(200);
  return { res, ics: await res.text() };
}

describe("the server", () => {
  it("names itself and says when to use its tools", async () => {
    const client = await connect();
    expect(client.getServerVersion()?.title).toBe("Homework Sidekick");
    expect(client.getInstructions()).toMatch(/homework in any language/);
    expect(client.getInstructions()).toMatch(/never put the child's name/i);
    await client.close();
  });
});

describe("make_review_calendar over MCP", () => {
  it("is listed with a description that keeps names out", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    await client.close();
    const tool = tools.find((t) => t.name === "make_review_calendar")!;
    expect(tool).toBeDefined();
    expect(tool.description).toMatch(/leave the child's name, .* out of every field/i);
    expect(Object.keys(tool.inputSchema.properties ?? {})).toEqual(["cards", "language", "start", "time", "local_time"]);
  });

  it("uses the phone's own time for a family outside Finland, and takes any parent language", async () => {
    const result = await makeCalendar({ cards: cards(1), start: "2026-12-02", time: "18:30", language: "uk", local_time: true });
    expect(result.content[0].text).toContain("at 18:30 local time");
    const ics = await (await workerFetch(result.structuredContent!.url)).text();
    expect(ics).toContain("DTSTART:20261203T183000");
    expect(ics).not.toContain("Helsinki");
    expect(ics).toContain("Dinner review");
    expect((await makeCalendar({ cards: cards(1), language: "not a language" })).isError).toBe(true);
  });

  it("schedules day 1, 3 and 7 and serves the file from the link", async () => {
    const result = await makeCalendar({ cards: cards(2), start: "2026-12-02", time: "18:30" });
    expect(result.isError).toBeFalsy();
    const out = result.structuredContent!;
    expect(out.summary).toBe("3 reminder days for 2 cards");
    expect(out.reminderDates).toEqual(["2026-12-03", "2026-12-05", "2026-12-09"]);
    expect(out.time).toBe("18:30");
    expect(result.content[0].text).toContain("2026-12-03, 2026-12-05, 2026-12-09 at 18:30 Helsinki time");
    expect(result.content[0].text).toContain(out.url);
    expect(out.url).toMatch(new RegExp(`^${ORIGIN}/calendar/[A-Za-z0-9_-]{32}$`));

    const { res, ics } = await fetchCalendar(out.url);
    expect(res.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="kertaus.ics"');
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.replaceAll("\r\n", "")).not.toContain("\n");

    const ev = events(ics);
    expect(ev.map((e) => e.start)).toEqual(["20261203T183000", "20261205T183000", "20261209T183000"]);
    expect(ev.map((e) => e.end)).toEqual(["20261203T184000", "20261205T184000", "20261209T184000"]);
    expect(ev[0].description).toContain("[第1天] topic 1");
    expect(ev[1].description).toContain("[第3天] topic 2");
    expect(ev[2].description).toContain("[第7天] topic 1");
    // Every reminder ends with what to do next; day 14 is named only on day 7 and gets no event of its own.
    const keep = "\\n\\n✓ 答对：保留下一次提醒  ✗ 答错：明天换一种问法再问";
    const last = "\\n\\n✓ 答对：第 14 天左右再问一次  ✗ 答错：明天换一种问法再问";
    expect(ev.map((e) => e.description.endsWith(keep))).toEqual([true, true, false]);
    expect(ev[2].description.endsWith(last)).toBe(true);
  });

  it("gives an evening with day-3 and day-7 cards both next-step lines, labelled", async () => {
    const result = await makeCalendar({ cards: cards(10), start: "2026-12-02", language: "en" });
    const ev = events((await fetchCalendar(result.structuredContent!.url)).ics);
    const mixed = ev.filter((e) => e.description.includes("[Day 3]") && e.description.includes("[Day 7]"));
    expect(mixed.length).toBeGreaterThan(0);
    for (const e of mixed) {
      expect(e.description.endsWith(
        "\\n\\n[Day 1/3] ✓ Right: keep the next reminder  ✗ Wrong: ask again tomorrow\\, in a different way" +
          "\\n[Day 7] ✓ Right: ask once more around day 14  ✗ Wrong: ask again tomorrow\\, in a different way",
      )).toBe(true);
    }
  });

  it("puts at most three cards on an evening and spills the rest to the next day", async () => {
    const result = await makeCalendar({ cards: cards(7), start: "2026-12-02" });
    const out = result.structuredContent!;
    const ev = events((await fetchCalendar(out.url)).ics);
    const perDay = ev.map((e) => (e.description.match(/\[第\d天\]/g) ?? []).length);
    expect(Math.max(...perDay)).toBe(3);
    expect(perDay.reduce((a, b) => a + b, 0)).toBe(21);
    expect(ev.map((e) => e.summary)).toEqual(perDay.map((n) => `🍚 饭桌复习 ${n} 题（30 秒/题）`));
    // Day 1 cards fill Dec 3, 4 and 5 (3+3+1); day 3 cards then fill Dec 5 and onwards.
    expect(ev.map((e) => e.start.slice(0, 8))).toEqual([
      "20261203", "20261204", "20261205", "20261206", "20261207", "20261209", "20261210", "20261211",
    ]);
    expect(out.summary).toBe(`${ev.length} reminder days for 7 cards`);
  });

  it("keeps the reminder at Helsinki wall time across the spring and autumn DST changes", async () => {
    for (const [start, days] of [
      ["2027-03-25", ["20270326", "20270328", "20270401"]], // EET -> EEST on 2027-03-28
      ["2027-10-28", ["20271029", "20271031", "20271104"]], // EEST -> EET on 2027-10-31
    ] as const) {
      const result = await makeCalendar({ cards: cards(1), start, time: "19:00" });
      const ics = (await fetchCalendar(result.structuredContent!.url)).ics;
      const ev = events(ics);
      expect(ev.map((e) => e.start)).toEqual(days.map((d) => `${d}T190000`));
      // The calendar's own VTIMEZONE rules must give the same UTC instant as the real Helsinki zone.
      for (const e of ev) expect(vtimezoneOffset(ics, e.start)).toBe(helsinkiOffset(e.start));
    }
  });

  it("defaults to today in Helsinki at 18:30", async () => {
    const result = await makeCalendar({ cards: cards(1) });
    const ev = events((await fetchCalendar(result.structuredContent!.url)).ics);
    const [y, m, d] = helsinkiToday().split("-").map(Number);
    const next = new Date(Date.UTC(y, m - 1, d + 1));
    const ymd = next.toISOString().slice(0, 10).replaceAll("-", "");
    expect(ev[0].start).toBe(`${ymd}T183000`);
  });

  it("stores the file with a 24-hour expiry", async () => {
    const before = Math.floor(Date.now() / 1000);
    const result = await makeCalendar({ cards: cards(1), start: "2026-12-02" });
    const key = result.structuredContent!.url.split("/calendar/")[1];
    const listed = (await env.FILES.list()).keys.find((k) => k.name === key);
    expect(listed?.expiration).toBeGreaterThanOrEqual(before + 86_400);
    expect(listed?.expiration).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 86_400 + 1);
  });

  it("gives 404 for an unknown key and for a key that has expired", async () => {
    expect((await workerFetch(`${ORIGIN}/calendar/not-a-real-key`)).status).toBe(404);
    expect((await workerFetch(`${ORIGIN}/calendar/`)).status).toBe(404);
    const result = await makeCalendar({ cards: cards(1), start: "2026-12-02" });
    const url = result.structuredContent!.url;
    await env.FILES.delete(url.split("/calendar/")[1]); // what KV does when the TTL runs out
    expect((await workerFetch(url)).status).toBe(404);
  });

  it("refuses bad input with a clear error", async () => {
    const badDate = await makeCalendar({ cards: cards(1), start: "2026-02-30" });
    expect(badDate.isError).toBe(true);
    expect(badDate.content[0].text).toContain("not a real date");
    const badTime = await makeCalendar({ cards: cards(1), time: "25:00" });
    expect(badTime.isError).toBe(true);
    const tooMany = await makeCalendar({ cards: cards(31) });
    expect(tooMany.isError).toBe(true);
  });

  it("answers GET /mcp with 405 (stateless, no stream)", async () => {
    expect((await workerFetch(`${ORIGIN}/mcp`)).status).toBe(405);
  });
});

/** UTC offset in minutes the real Europe/Helsinki zone has at a Helsinki wall time. */
function helsinkiOffset(local: string): number {
  const wall = Date.UTC(+local.slice(0, 4), +local.slice(4, 6) - 1, +local.slice(6, 8), +local.slice(9, 11), +local.slice(11, 13));
  for (const guess of [120, 180]) {
    const instant = new Date(wall - guess * 60_000);
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Helsinki", timeZoneName: "longOffset" })
      .formatToParts(instant).find((p) => p.type === "timeZoneName")!.value; // "GMT+02:00"
    if (parts === `GMT+0${guess / 60}:00`) return guess;
  }
  throw new Error(`no offset for ${local}`);
}

/** UTC offset in minutes that the file's VTIMEZONE (last-Sunday RRULEs) gives a wall time. */
function vtimezoneOffset(ics: string, local: string): number {
  const tz = ics.slice(ics.indexOf("BEGIN:VTIMEZONE"), ics.indexOf("END:VTIMEZONE"));
  const rule = (kind: string) => {
    const block = tz.slice(tz.indexOf(`BEGIN:${kind}`), tz.indexOf(`END:${kind}`));
    const month = +/BYMONTH=(\d+)/.exec(block)![1];
    expect(block).toContain("BYDAY=-1SU");
    const at = /DTSTART:\d{8}T(\d{2})(\d{2})/.exec(block)!;
    const to = /TZOFFSETTO:\+(\d{2})(\d{2})/.exec(block)!;
    return { month, hour: +at[1], minute: +at[2], offset: +to[1] * 60 + +to[2] };
  };
  const year = +local.slice(0, 4);
  const wall = Date.UTC(year, +local.slice(4, 6) - 1, +local.slice(6, 8), +local.slice(9, 11), +local.slice(11, 13));
  const lastSunday = (r: ReturnType<typeof rule>) => {
    const last = new Date(Date.UTC(year, r.month, 0));
    return Date.UTC(year, r.month - 1, last.getUTCDate() - last.getUTCDay(), r.hour, r.minute);
  };
  const dst = rule("DAYLIGHT");
  const std = rule("STANDARD");
  return wall >= lastSunday(dst) && wall < lastSunday(std) ? dst.offset : std.offset;
}
