import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import sample from "./fixtures/sheets/sample-sheet.json";
import koeZh from "./fixtures/sheets/koe-zh.json";
import { connect, makeSheet, ORIGIN, sheetPages, workerFetch } from "./helpers";

async function fetchSheet(url: string) {
  const res = await workerFetch(url);
  expect(res.status).toBe(200);
  return { res, html: await res.text() };
}

describe("make_practice_sheet over MCP", () => {
  it("is listed with a description that keeps names out", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    await client.close();
    const tool = tools.find((t) => t.name === "make_practice_sheet")!;
    expect(tool).toBeDefined();
    expect(tool.description).toMatch(/leave the child's name, .* out of every field/i);
    expect(JSON.stringify(tool.inputSchema)).toMatch(/trap must differ from its answer/i);
    expect(Object.keys(tool.inputSchema.properties ?? {})).toEqual(["language", "school_language", "mode", "instructions", "title", "subtitle", "date", "keywords", "carry_over", "teach_back", "problems"]);
    expect(tool.inputSchema.required).toEqual(["language", "problems"]);
  });

  it("builds the child's sheet and serves it from the link", async () => {
    const result = await makeSheet(sample);
    expect(result.isError).toBeFalsy();
    const out = result.structuredContent!;
    expect(out.summary).toBe("Practice sheet with 3 problems, answers on a tear-off page");
    expect(out.problems).toBe(3);
    expect(result.content[0].text).toContain(out.url);
    expect(out.url).toMatch(new RegExp(`^${ORIGIN}/sheet/[A-Za-z0-9_-]{32}$`));

    const { res, html } = await fetchSheet(out.url);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe('inline; filename="harjoitus.html"');
    expect(res.headers.get("cache-control")).toBe("private, no-store");

    const { child } = sheetPages(html);
    expect(child).toContain(`<h1>${sample.title}</h1>`);
    expect(child).toContain("<span>Päivä: 2026-12-03</span>");
    expect(child).toContain("<div class='kw'>🔑 <b>jäljellä</b> – 剩下 · <b>yhteensä</b> – 一共 · <b>kaksi kertaa niin paljon</b> – 两倍那么多</div>");
    for (const [i, p] of sample.problems.entries()) {
      expect(child).toContain(`<span class='lvl'>${p.level}</span>${i + 1}. ${p.text}</div>`);
    }
    expect(child.match(/<div class='line'><\/div>/g)!.length).toBe(3 + 3 + 5);
    expect(child.match(/Vastaus: _+/g)!.length).toBe(3);
  });

  it("keeps answers, hints and traps on the tear-off page only", async () => {
    const problems = [
      ...sample.problems,
      { level: "L1", text: "Laske: 3/4 + 1/8", parent_note: "分母不同先通分", answer: "7/8", trap: "4/12", trap_note: "没有通分" },
      { text: "Tee uudelleen vihkoon: kirja s.68 T.1", work_lines: 0 },
    ];
    const result = await makeSheet({ ...sample, problems });
    const { child, tearOff } = sheetPages((await fetchSheet(result.structuredContent!.url)).html);

    expect(tearOff).toMatch(/^<div class='tear'><div class='cut'>✂ 答案页（家长保留）<\/div>/);
    expect(tearOff).toContain(`<div class='sub'>${sample.subtitle}</div>`);
    const items = tearOff.match(/<li>.*<\/li>/g)!;
    expect(items).toHaveLength(5);
    expect(items[0]).toBe(`<li>${sample.problems[0].answer}<div class='note'>提示：${sample.problems[0].parent_note}</div></li>`);
    expect(items[3]).toBe(
      "<li>7/8<div class='note'>提示：分母不同先通分</div><div class='note'>⚠️ 如果孩子算出 4/12，就是老毛病又犯了（没有通分）</div></li>",
    );
    expect(items[4]).toBe("<li>对照课本答案或老师原来的批改</li>");

    for (const p of problems) {
      for (const hidden of [p.answer, p.parent_note, "trap" in p ? p.trap : undefined]) {
        if (hidden) expect(child).not.toContain(hidden);
      }
    }
    expect(child).not.toContain(sample.subtitle);
  });

  it("escapes HTML in every field", async () => {
    const result = await makeSheet({
      title: "<script>alert(1)</script>",
      problems: [{ text: `a < b & "c"`, answer: "it's <b>", parent_note: "<img src=x>" }],
    });
    const html = (await fetchSheet(result.structuredContent!.url)).html;
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("<h1>&lt;script&gt;alert(1)&lt;/script&gt;</h1>");
    expect(html).toContain("1. a &lt; b &amp; &quot;c&quot;</div>");
    expect(html).toContain("<li>it&#x27;s &lt;b&gt;<div class='note'>提示：&lt;img src=x&gt;</div></li>");
  });

  it("refuses a problem whose trap equals its answer, naming the problem and the fix", async () => {
    const result = await makeSheet({
      problems: [
        { text: "Laske: 0,2 + 0,3", answer: "0,5", trap: "0,7" },
        { text: "Laske: 1,5 · 2", answer: "3,0", trap: "3.0" },
      ],
    });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(result.content[0].text).toBe(
      "problem 2: trap answer equals the correct answer (3.0); change the numbers so the old mistake gives a different result",
    );
  });

  it("stores the file with a 24-hour expiry", async () => {
    const before = Math.floor(Date.now() / 1000);
    const result = await makeSheet(sample);
    const key = result.structuredContent!.url.split("/sheet/")[1];
    const listed = (await env.FILES.list()).keys.find((k) => k.name === key);
    expect(listed?.expiration).toBeGreaterThanOrEqual(before + 86_400);
    expect(listed?.expiration).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 86_400 + 1);
    const expiresAt = Date.parse(result.structuredContent!.expiresAt) / 1000;
    expect(Math.abs(expiresAt - listed!.expiration!)).toBeLessThanOrEqual(2);
  });

  it("gives 404 for an unknown key and for a key that has expired", async () => {
    expect((await workerFetch(`${ORIGIN}/sheet/not-a-real-key`)).status).toBe(404);
    expect((await workerFetch(`${ORIGIN}/sheet/`)).status).toBe(404);
    const result = await makeSheet(sample);
    const url = result.structuredContent!.url;
    await env.FILES.delete(url.split("/sheet/")[1]); // what KV does when the TTL runs out
    const res = await workerFetch(url);
    expect(res.status).toBe(404);
    expect(await res.text()).toContain("Practice sheet links work for 24 hours");
  });

  it("refuses bad input with an error", async () => {
    expect((await makeSheet({ problems: [] })).isError).toBe(true);
    const tooMany = Array.from({ length: 31 }, (_, i) => ({ text: `${i} + 1` }));
    expect((await makeSheet({ problems: tooMany })).isError).toBe(true);
    expect((await makeSheet({ problems: [{ text: "x", work_lines: -1 }] })).isError).toBe(true);
    expect((await makeSheet({ problems: [{ text: "x" }], keywords: [["only one"]] })).isError).toBe(true);
    expect((await makeSheet({ mode: "test", problems: [{ text: "x" }] })).isError).toBe(true);
    expect((await makeSheet({ mode: "koe", problems: [{ text: "x", points: 0 }] })).isError).toBe(true);
    expect((await makeSheet({ mode: "koe", problems: [{ text: "x", points: 1.5 }] })).isError).toBe(true);
    expect((await makeSheet({ mode: "koe", problems: [{ text: "x", points: 21 }] })).isError).toBe(true);
  });
});

describe("make_practice_sheet in mock exam mode (koe)", () => {
  it("shows points and the maximum to the child, and keeps the key on the tear-off page", async () => {
    const result = await makeSheet(koeZh);
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent!.summary).toBe("Mock exam with 7 questions, answer key on a tear-off page");
    expect(result.content[0].text).toContain("Printable exam");
    const { html } = await fetchSheet(result.structuredContent!.url);
    const { child, tearOff } = sheetPages(html);
    // 1+1+3+1+2+2 = 10; the bonus question is not counted.
    expect(child).toContain("Maksimipisteet: 10 p. · Pisteesi: ______ / 10");
    expect(child).toContain("<span class='pts'>(3 p.)</span>");
    expect(child).toContain("<div class='q'>+ Lisätehtävä");
    for (const p of koeZh.problems) {
      if (p.answer) expect(child).not.toContain(p.answer);
      if ("accept" in p) expect(child).not.toContain(p.accept as string);
    }
    expect(tearOff).toContain("答案钥匙和评分");
    expect(tearOff).toContain("也算对：höyrystyy");
    expect(tearOff).toContain("(1 p.，附加)");
  });

  it("leaves keywords and levels off the exam", async () => {
    const result = await makeSheet({ mode: "koe", keywords: [["virveli", "snare"]], problems: [{ level: "L1", text: "Kysymys", answer: "x" }] });
    const { html } = await fetchSheet(result.structuredContent!.url);
    expect(html).not.toContain("virveli");
    expect(html).not.toContain("class='lvl'");
  });
});

describe("make_practice_sheet carry_over box", () => {
  const carry = ["Lue koko tehtävä ennen kuin lasket.", "Tarkista yksikkö."];
  const box = (title: string) =>
    `<div class='carry'><b>${title}</b><ul><li>${carry[0]}</li><li>${carry[1]}</li></ul></div>`;

  it("prints the box at the end of the child's page, titled in the school's language, in both modes", async () => {
    for (const [language, school_language, mode, title] of [
      ["zh", undefined, "harjoitus", "Muista viime kerrasta"],
      ["en", "fi", "koe", "Muista viime kerrasta"],
      ["zh", "sv", "koe", "Kom ihåg från förra gången"],
      ["fi", "sv", "harjoitus", "Kom ihåg från förra gången"],
    ] as const) {
      const result = await makeSheet({ language, school_language, mode, carry_over: carry, problems: [{ text: "Kysymys", answer: "x" }] });
      expect(result.isError).toBeFalsy();
      const { child, tearOff } = sheetPages((await fetchSheet(result.structuredContent!.url)).html);
      expect(child.endsWith(box(title) + "\n")).toBe(true);
      expect(tearOff).not.toContain("carry");
    }
  });

  it("leaves the sheet as before when carry_over is left out or empty", async () => {
    for (const extra of [{}, { carry_over: [] }]) {
      const { html } = await fetchSheet((await makeSheet({ ...sample, ...extra })).structuredContent!.url);
      expect(html).not.toContain("carry");
    }
  });

  it("refuses more than three items or an item over 80 characters", async () => {
    const tooMany = await makeSheet({ carry_over: ["a", "b", "c", "d"], problems: [{ text: "x" }] });
    expect(tooMany.isError).toBe(true);
    expect(tooMany.content[0].text).toBe("carry_over has 4 items, at most 3 are allowed; keep the ones that matter most");
    const tooLong = await makeSheet({ carry_over: ["x".repeat(81)], problems: [{ text: "x" }] });
    expect(tooLong.isError).toBe(true);
    expect(tooLong.content[0].text).toBe("carry_over item 1 is 81 characters, at most 80 are allowed; shorten it");
    const empty = await makeSheet({ carry_over: ["  "], problems: [{ text: "x" }] });
    expect(empty.content[0].text).toBe("carry_over item 1 is empty");
  });

  it("refuses Chinese and error codes, which belong in the chat with the parent", async () => {
    const zh = await makeSheet({ carry_over: ["先读完整道题"], problems: [{ text: "x" }] });
    expect(zh.isError).toBe(true);
    expect(zh.content[0].text).toBe("carry_over item 1 has Chinese characters; write the reminder for the child in the school's language");
    const code = await makeSheet({ carry_over: ["ok", "jäljellä R1"], problems: [{ text: "x" }] });
    expect(code.isError).toBe(true);
    expect(code.content[0].text).toMatch(/^carry_over item 2 has an error code;/);
    const fine = await makeSheet({ carry_over: ["Laske 3R-tehtävät ja V10 uudelleen."], problems: [{ text: "x" }] });
    expect(fine.isError).toBeFalsy();
  });

  it("prints the child's page in Swedish for a Swedish school, the answer page in the parent's language", async () => {
    const result = await makeSheet({ language: "zh", school_language: "sv", mode: "koe", problems: [{ text: "Fråga", answer: "x" }] });
    const { child, tearOff } = sheetPages((await fetchSheet(result.structuredContent!.url)).html);
    expect(child).toContain("<h1>Övning</h1>");
    expect(child).toContain("Namn: ");
    expect(child).toContain("Maxpoäng: 1 p. · Dina poäng: ______ / 1");
    expect(child).toContain("Svar: ");
    expect(child).not.toMatch(/Nimi|Päivä|Vastaus/);
    expect(tearOff).toContain("答案钥匙");
  });
});
