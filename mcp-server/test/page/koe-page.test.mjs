import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { constants } from "node:zlib";
import { describe, expect, it } from "vitest";
import { inline, openPage, pack } from "./browser.mjs";

const golden = (name) => JSON.parse(readFileSync(new URL(`../fixtures/pages/${name}.json`, import.meta.url), "utf8"));
const FI = golden("koe-fi");
const SV = golden("koe-sv");
const HOSTILE = golden("koe-hostile");
const q = (over = {}) => ({ q: "Kysymys?", a: "vastaus", p: 1, w: 1, ...over });
const exam = (p, over = {}) => ({ s: "fi", l: "zh", t: "Koe", p, ...over });
const link = (e) => `#d=${pack(e)}`;
const hint = (page, n) => [...page.question(n).all()].find((x) => /\bhint\b/.test(x.attrs.class ?? "")).textContent;
const missedOf = (page) => page.byText("Avaa kertaus nyt")[0].attrs.href;

/** Answers every question with `answers` and opens the check view. */
function checked(e, answers, options = {}) {
  const page = openPage({ hash: link(e), ...options });
  answers.forEach((a, i) => page.answer(i + 1, a));
  page.press("Tarkista vastaukset");
  if (page.byText("Tarkista silti").length) page.press("Tarkista silti");
  return page;
}

describe("reading the exam", () => {
  it("unpacks every kind of deflate block, and plain data in a file", () => {
    const long = exam(Array.from({ length: 30 }, (_, i) => q({ q: `Kysymys ${i}: ${"äöå 漢字 ".repeat(i)}` })));
    for (const e of [FI, SV, HOSTILE, long]) {
      for (const options of [{ level: 0 }, { strategy: constants.Z_FIXED }, { level: 1 }, { level: 9 }, { strategy: constants.Z_HUFFMAN_ONLY }]) {
        const page = openPage({ hash: `#d=${pack(e, options)}` });
        for (const p of e.p) expect(page.text).toContain(p.q.replace(/^(Lisätehtävä|Extrauppgift): /, ""));
      }
      expect(openPage({ inlined: inline(e) }).text).toContain(e.p[0].q);
    }
  });

  it("does not show any answer before the check", () => {
    const page = openPage({ hash: link(FI) });
    for (const p of FI.p) {
      expect(page.text).not.toContain(p.a);
      if (p.n) expect(page.text).not.toContain(p.n);
    }
  });

  it("says so when the link is empty, cut off or not an exam", () => {
    const data = pack(FI);
    const bad = ["", "#", "#d=", "#d=zzzz", "#d=x123", `#d=${data.slice(0, data.length - 20)}`, "#d=jbnVsbA", "#kertaus=1",
      link({ p: [] }), link({ p: "x" }), link({ p: [null, 5, { q: 7 }] }), link([1])];
    for (const hash of bad) {
      const page = openPage({ hash });
      expect(page.text, hash).toContain("Linkki ei toimi");
      expect(page.text).toContain("Länken fungerar inte");
    }
  });

  it("stops at a link that unpacks into something huge", () => {
    expect(openPage({ hash: link(exam([q({ q: "a".repeat(3_000_000) })])) }).text).toContain("Linkki ei toimi");
  });

  it("refuses a link far longer than the server makes, before unpacking it", () => {
    // Empty fixed-Huffman blocks: 10 bits each, valid deflate, and slow to walk through.
    const blocks = Buffer.alloc(200_000);
    for (let bit = 1; bit < blocks.length * 8; bit += 10) blocks[bit >> 3] |= 1 << (bit & 7);
    const started = Date.now();
    expect(openPage({ hash: `#d=z${blocks.toString("base64url")}` }).text).toContain("Linkki ei toimi");
    expect(Date.now() - started).toBeLessThan(1_000);
    // A file made on the computer holds plain JSON and may be longer.
    const big = exam(Array.from({ length: 30 }, (_, i) => q({ q: `Kysymys ${i} ${"ä".repeat(450)}`, a: "b".repeat(500), n: "漢".repeat(500) })));
    expect(inline(big).length).toBeGreaterThan(16_000);
    expect(openPage({ inlined: inline(big) }).text).toContain("Kysymys 29");
  });

  it("survives what chat apps do to links", () => {
    const d = pack(FI);
    for (const hash of [`#d=${d}.`, `#d=${d})`, `#d%3D${d}`, `#d=${d}&amp;kertaus=1-2&amp;t=20261226&amp;r=1`, `#d=${d}&fbclid=abc`]) {
      expect(openPage({ hash }).text).toContain(FI.t);
    }
  });

  it("takes only known fields as known types", () => {
    const page = openPage({ hash: link({ s: "xx", l: "<b>", t: { a: 1 }, i: 5, k: [1, "Muista"], p: [q({ p: 1e9, w: -4, a: ["x"] }), q({ p: "3" })] }) });
    expect(page.text).toContain("Practice test");
    expect(page.text).toContain("Total marks: 2");
    expect(page.text).toContain("Muista");
  });
});

describe("hostile text", () => {
  it("stays text, before and after the check", () => {
    const allowed = new Set(["main", "section", "h1", "h2", "p", "div", "span", "form", "label", "input", "textarea", "button",
      "strong", "small", "ul", "li", "a", "details", "summary", "output", "#text"]);
    const page = openPage({ hash: link(HOSTILE) });
    page.answer(1, "<script>alert(9)</script>");
    const look = () => {
      for (const tag of page.tags()) expect(allowed.has(tag), tag).toBe(true);
      for (const n of page.app.all()) {
        for (const [k, v] of Object.entries(n.attrs)) {
          expect(k).not.toMatch(/^on/);
          if (k === "href") expect(v).toMatch(/^#/);
        }
      }
    };
    look();
    expect(page.text).toContain("</script><script>alert(1)</script>");
    page.press("Tarkista vastaukset");
    page.press("Tarkista silti");
    look();
    expect(page.text).toContain("</main><svg onload=alert(4)>");
    expect(page.text).toContain("<script>alert(9)</script>");
  });

  it("cannot add lines to the calendar file", () => {
    const page = checked(exam([q()], { t: "Koe\r\nATTACH:https://evil.test\rX:1\nEND:VEVENT" }), ["väärin"]);
    page.press("✗ Ei vielä");
    page.press("Muistutus kalenteriin");
    const lines = page.blobs[0].split("\r\n");
    expect(lines.filter((l) => /^(ATTACH|X:)/.test(l))).toEqual([]);
    expect(lines.filter((l) => l === "END:VEVENT")).toHaveLength(1);
    expect(page.blobs[0].replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
  });
});

describe("questions that ask for a reason", () => {
  const asks = (p, over) => openPage({ hash: link(exam([q(p)], over)) });
  const tag = (page) => [...page.question(1).all()].find((n) => ["input", "textarea"].includes(n.tag ?? n.tagName?.toLowerCase())).tag;
  it("give room for a sentence, also when the instruction comes last", () => {
    for (const text of ["Tarvitaanko kypärää? Perustele vastauksesi.", "Perustele.", "Behövs hjälm? Motivera ditt svar.", "Miksi? Selitä omin sanoin."]) {
      expect(tag(asks({ q: text, a: "Kyllä, koska" })), text).toBe("textarea");
    }
    expect(tag(asks({ q: "Miksi jää kelluu?", a: "Jää on kevyempää kuin vesi, joten se jää pinnalle." }))).toBe("textarea");
    expect(tag(asks({ q: "Paljonko on 3 + 4?", a: "7" }))).toBe("input");
    expect(tag(asks({ q: "Vertaa lukuja. Kumpi on suurempi, 0,5 vai 0,05?", a: "0,5" }))).toBe("input");
  });
  it("ask the child whether the reason is there, and never mark it for them", () => {
    const p = { q: "Tarvitaanko kypärää? Perustele vastauksesi.", a: "Kyllä, koska se suojaa päätä." };
    for (const answer of ["Kyllä.", p.a]) {
      const page = checked(exam([q(p)]), [answer]);
      expect(hint(page, 1)).toContain("Kirjoititko myös syyn?");
      expect([...page.question(1).all()].some((n) => n.attrs["aria-pressed"] === "true")).toBe(false);
    }
    const sv = openPage({ hash: link(exam([q({ q: "Behövs hjälm? Motivera ditt svar.", a: "Ja" })], { s: "sv" })) });
    sv.answer(1, "Ja");
    sv.press("Kontrollera svaren");
    expect(hint(sv, 1)).toContain("Skrev du också en orsak?");
  });
});

describe("suggested points", () => {
  const say = (p, a) => {
    const page = checked(exam([q(p)]), [a]);
    return { hint: hint(page, 1), marked: [...page.question(1).all()].some((n) => n.attrs["aria-pressed"] === "true") };
  };
  it("fills points in only for an exact match or a full list", () => {
    expect(say({ a: "vesi haihtuu (muuttuu höyryksi)", c: "höyrystyy" }, "Vesi haihtuu.").marked).toBe(true);
    expect(say({ a: "vesi haihtuu", c: "höyrystyy, haihtuu" }, "haihtuu").marked).toBe(true);
    expect(say({ a: "maan alla oleva vesi", c: "vesi, joka on maan alla" }, "vesi").marked).toBe(false);
    expect(say({ a: "vesi haihtuu" }, "vesi ei haihdu").marked).toBe(false);
    expect(say({ a: "vesisade, lumi, rae", p: 3 }, "lunta, rakeita ja vesisadetta").marked).toBe(true);
    expect(say({ a: "vesisade, lumi, rae", p: 3 }, "lunta ja rakeita")).toEqual({ hint: "Löytyi 2/3. Merkitse pisteet itse napeilla + ja −.", marked: false });
    expect(say({ a: "regn, snö, hagel", p: 3 }, "snö och hagel och regn").marked).toBe(true);
    expect(say({ q: "Selitä omin sanoin, miksi.", a: "koska" }, "koska").marked).toBe(false);
  });
  it("does not fill in a list when an item is missing, doubled or wrong", () => {
    const compare = "Vertaa itse mallivastaukseen ja merkitse.";
    expect(say({ a: "sade; lumi", c: "vesisade", p: 2 }, "sade, vesisade")).toEqual({ hint: compare, marked: false });
    expect(say({ a: "joki; järvi; meri", c: "puro; oja", p: 3 }, "joki, puro, oja")).toEqual({ hint: compare, marked: false });
    expect(say({ a: "sade; lumi", p: 2 }, "sade, lumi, aurinko, tuuli")).toEqual({ hint: compare, marked: false });
    // One accepted alternative is not the whole list, not even word for word.
    expect(say({ a: "joki; järvi; meri", c: "puro; oja", p: 3 }, "puro").marked).toBe(false);
    expect(say({ a: "joki; järvi", c: "puro" }, "puro").marked).toBe(false);
    expect(say({ a: "sade; lumi", p: 2 }, "sade, sade").hint).toBe("Löytyi 1/2. Merkitse pisteet itse napeilla + ja −.");
    expect(say({ a: "sade; lumi; rae; räntä", p: 2 }, "sade, lumi").marked).toBe(false);
    expect(say({ a: "sade; lumi", c: "vesisade", p: 2 }, "lunta ja vesisadetta").marked).toBe(true);
  });
  it("does not mix up signs, decimals and fractions", () => {
    expect(say({ a: "-5" }, "−5").marked).toBe(true);
    expect(say({ a: "-5" }, "5").marked).toBe(false);
    expect(say({ a: "2,5 cm" }, "2.5cm").marked).toBe(true);
    expect(say({ a: "2,5", p: 2 }, "5, 2").marked).toBe(false);
    expect(say({ a: "3/4" }, "3 4").marked).toBe(false);
    expect(say({ a: "x > 5" }, "x < 5").marked).toBe(false);
    expect(say({ a: "2 (3 + 4)" }, "2").marked).toBe(false);
  });
  it("gives 0 for a blank answer and leaves a question without a model answer to the child", () => {
    expect(say({}, "")).toEqual({ hint: "Vastaus puuttuu.", marked: true });
    expect(say({ a: undefined }, "jotain")).toEqual({ hint: "Tähän ei ole mallivastausta. Tarkista koealueen materiaalista.", marked: false });
  });
});

describe("result and review", () => {
  const four = exam([q({ q: "Yksi?", a: "a" }), q({ q: "Kaksi?", a: "b" }), q({ q: "Kolme?", a: "c", p: 2 }), q({ q: "Lisätehtävä: Neljä?", a: "d", b: 1 })]);

  it("shows points with a small percentage, and no review link until all are marked", () => {
    const page = checked(four, ["a", "x", "c", "d"]);
    expect(page.byText("Avaa kertaus nyt")).toHaveLength(0);
    expect(page.text).toContain("Merkitsemättä: 1 tehtävä.");
    expect(page.byText("2").map((n) => [n.attrs.href, n.attrs["aria-label"]])).toEqual([["#q1", "Tehtävä 2"]]);
    page.press("✗ Ei vielä", 1);
    const big = [...page.app.all()].find((n) => n.attrs.class === "big");
    expect(big.nodes[0].textContent).toBe("3 + 1 / 4");
    expect(big.nodes[1].tag).toBe("small");
    expect(big.nodes[1].textContent).toBe("75 % (lisätehtävästä +1)");
    expect(page.text).not.toContain("Väärin");
  });

  it("keeps the exam's own numbers in the review, and gives every round its own answers", () => {
    const page = checked(four, ["a", "x", "x", "d"], { now: "2026-12-23T10:00:00Z" });
    page.press("✗ Ei vielä", 1);
    page.press("✗ Ei vielä", 2);
    expect(missedOf(page)).toBe(`#d=${pack(four)}&kertaus=2-3&t=20261223&r=1`);
    page.press("Avaa kertaus nyt");
    const numbers = () => [...page.app.all()].filter((n) => n.attrs.class === "q-num").map((n) => n.textContent);
    expect(numbers()).toEqual(["2", "3"]);
    expect(page.text).toContain("2 tehtävää");
    page.answer(2, "yhä väärin");
    page.answer(3, "c");
    page.press("Tarkista vastaukset");
    page.press("✗ Ei vielä", 0);
    expect(missedOf(page)).toMatch(/&kertaus=2&t=20261223&r=2$/);
    page.press("Avaa kertaus nyt");
    expect(numbers()).toEqual(["2"]);
    expect(page.text).toContain("1 tehtävä");
    expect(page.text).not.toContain("1 tehtävää");
    expect([...page.app.all()].find((n) => n.tag === "input").value).toBe("");
    page.press("Koko koe");
    expect(numbers()).toEqual(["1", "2", "3", "4"]);
    expect(page.text).toContain("Mallivastaus"); // the first round is still there
    expect(page.storage.size).toBe(2);
  });

  it("reviews a missed bonus question, and never says all is right then", () => {
    const page = checked(four, ["a", "b", "c", "x"], { now: "2026-12-23T10:00:00Z" });
    page.press("✗ Ei vielä", 3);
    expect(page.text).toContain("4 / 4");
    expect(page.text).toContain("4. Neljä?");
    expect(page.text).not.toContain("Kaikki oikein, ei kerrattavaa!");
    expect(missedOf(page)).toMatch(/&kertaus=4&t=20261223&r=1$/);
    // In the review it is an ordinary question: 1 / 1, not 0 + 1 / 0.
    page.press("Avaa kertaus nyt");
    expect(page.text).toContain("Maksimipisteet: 1");
    page.answer(4, "d");
    page.press("Tarkista vastaukset");
    expect([...page.app.all()].find((n) => n.attrs.class === "big").textContent).toBe("1 / 1100 %");
    expect(page.text).toContain("Kaikki oikein, ei kerrattavaa!");
  });

  it("opens an empty review after the exam was started over the same day", () => {
    const other = checked(exam([q({ q: "Muu?" })]), ["x"]);
    const page = checked(four, ["a", "x", "c", "d"], { now: "2026-12-23T10:00:00Z", storage: other.storage });
    const missSecond = () => page.press("✗ Ei vielä", page.byText("✗ Ei vielä").length > 1 ? 1 : 0);
    const review = () => {
      page.press("Avaa kertaus nyt");
      expect(page.byText("Tarkista vastaukset")).toHaveLength(1);
      expect(page.text).not.toContain("Mallivastaus");
      page.answer(2, "x");
      page.press("Tarkista vastaukset");
      missSecond();
    };
    const startOver = () => { page.press("Aloita alusta"); page.press("Kyllä, aloita alusta"); };
    missSecond();
    review();
    review(); // round 2
    page.press("Koko koe");
    startOver();
    expect(page.storage.size).toBe(1); // the other exam is untouched
    ["a", "x", "c", "d"].forEach((a, i) => page.answer(i + 1, a));
    page.press("Tarkista vastaukset");
    missSecond();
    review();
    review();
    // Starting a review over clears the later rounds too, not the exam.
    page.go(`#d=${pack(four)}&kertaus=2&t=20261223&r=1`);
    startOver();
    page.answer(2, "x");
    page.press("Tarkista vastaukset");
    missSecond();
    review();
    page.press("Koko koe");
    expect(page.text).toContain("Mallivastaus");
  });

  it("keeps two exams with the same title apart", () => {
    const storage = new Map();
    checked(four, ["a", "b", "c", "d"], { storage });
    const other = openPage({ hash: link(exam([q({ q: "Muu?" })])), storage });
    expect(other.byText("Tarkista vastaukset")).toHaveLength(1);
  });

  it("reads the review part strictly: known questions once, junk ignored", () => {
    const shown = (part) => {
      const page = openPage({ hash: `${link(four)}&${part}` });
      return [...page.app.all()].filter((n) => n.attrs.class === "q-num").map((n) => n.textContent).join("");
    };
    expect(shown("kertaus=3-1-3")).toBe("13");
    expect(shown("kertaus=2,3")).toBe("23");
    expect(shown("kertaus=2,,99,-0,abc")).toBe("2");
    for (const part of ["kertaus=", "kertaus=0", "kertaus=99", "kertaus=abc", "kertaus", "t=20261226"]) expect(shown(part), part).toBe("1234");
  });

  it("puts the whole exam in the reminder link, 3 days ahead in Finland", async () => {
    // 22:30 UTC on 23 December is already 24 December in Helsinki.
    const page = checked(four, ["x", "b", "c", "d"], { now: "2026-12-23T22:30:00Z" });
    page.press("✗ Ei vielä");
    expect(page.text).toContain("kolmen päivän päästä (27.12.)");
    expect(page.text).toContain("Jos koe on jo ennen sitä, tee kertaus nyt tai huomenna.");
    expect(page.text).toContain("Siinä on linkki kertaukseen.");
    page.press("Muistutus kalenteriin");
    const ics = page.blobs[0];
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    const url = `https://mcp.test/koe#d=${pack(four)}&kertaus=1&t=20261227&r=1`;
    const flat = ics.replaceAll("\r\n ", "");
    expect(flat).toContain(`\r\nURL:${url}\r\n`);
    expect(flat).toContain("DTSTART;TZID=Europe/Helsinki:20261227T183000");
    expect(flat).toContain("SUMMARY:Kertaus: Koe (1 tehtävä)");
    page.press("Kopioi kertauslinkki");
    await Promise.resolve();
    expect(page.copied).toEqual([url]);
    // Opened on another device, with nothing stored: the review works from the link alone.
    expect(openPage({ hash: url.slice(url.indexOf("#")) }).text).toContain("Yksi?");
  });

  it("does not put a folder path in a reminder made from a file on disk", () => {
    const page = openPage({ inlined: inline(four), protocol: "file:" });
    page.press("Tarkista vastaukset");
    page.press("Tarkista silti");
    expect(page.byText("Kopioi kertauslinkki")).toHaveLength(0);
    page.press("Muistutus kalenteriin");
    expect(page.blobs[0]).not.toContain("URL:");
    page.press("Avaa kertaus nyt");
    expect(page.location.hash).toMatch(/^#kertaus=1-2-3-4&t=\d{8}&r=1$/);
    expect(page.text).toContain("Yksi?");
  });
});

describe("the Google Calendar reminder", () => {
  const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36";
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 Version/26.1 Mobile/15E148 Safari/604.1";
  const one = exam([q({ q: "Yksi?" })]);
  const missed = (e, options) => {
    const page = checked(e, e.p.map(() => "x"), { now: "2026-12-23T22:30:00Z", ...options });
    for (const b of page.byText("✗ Ei vielä")) b.click();
    return page;
  };
  const linkOf = (page, label) => {
    const [a] = page.byText(label);
    expect(a.tag).toBe("a");
    expect(a.attrs).toMatchObject({ target: "_blank", rel: "noopener noreferrer" });
    return new URL(a.attrs.href);
  };

  it("comes first on Android, with the file second", () => {
    const page = missed(one, { userAgent: ANDROID });
    const url = linkOf(page, "Muistutus Google-kalenteriin");
    expect(page.byText("Muistutus Google-kalenteriin")[0].attrs.class).toContain("primary");
    expect(url.origin + url.pathname).toBe("https://calendar.google.com/calendar/render");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      action: "TEMPLATE", text: "Kertaus: Koe (1 tehtävä)", dates: "20261227T183000/20261227T184500", ctz: "Europe/Helsinki",
      details: `Avaa kertaus: https://mcp.test/koe#d=${pack(one)}&kertaus=1&t=20261227&r=1`,
    });
    expect(page.text).toContain("Paina siellä Tallenna. Muistutuksen tiedot lähetetään Googlelle.");
    page.press("Muu kalenteri (tiedosto)");
    expect(page.blobs[0]).toContain("BEGIN:VEVENT");
  });

  it("opens the file without a download name in Safari on an iPhone or iPad, and nowhere else", () => {
    const press = (userAgent, label, maxTouchPoints = 0) => {
      const page = missed(one, { userAgent, maxTouchPoints });
      page.press(label);
      return page.downloads;
    };
    const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15";
    expect(press(IPHONE, "Muistutus kalenteriin")).toEqual([null]);
    expect(press(mac, "Muistutus kalenteriin", 5)).toEqual([null]);
    expect(press(mac, "Muistutus kalenteriin")).toEqual(["kertaus.ics"]);
    expect(press(ANDROID, "Muu kalenteri (tiedosto)")).toEqual(["kertaus.ics"]);
    // Chrome, and a chat app's own browser: the file may get stuck, so Google comes first.
    const inApp = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
    for (const agent of [`${inApp} CriOS/143.0 Safari/604.1`, inApp, `${inApp} MicroMessenger/8.0.60`]) {
      expect(press(agent, "Muu kalenteri (tiedosto)")).toEqual(["kertaus.ics"]);
    }
  });

  it("comes second in Safari on an iPhone, after the file", () => {
    const page = missed(one, { userAgent: IPHONE });
    expect(page.byText("Muistutus kalenteriin")[0].attrs.class).toContain("primary");
    expect(linkOf(page, "Google-kalenteri").searchParams.get("details")).toContain("&kertaus=1&");
    expect(page.byText("Muistutus Google-kalenteriin")).toHaveLength(0);
  });

  it("leaves the review link out when Google would refuse the length, and says so", () => {
    const noise = (n, seed) => Array.from({ length: Math.ceil(n / 44) }, (_, i) => createHash("sha256").update(`${seed}${i}`).digest("base64")).join("").slice(0, n);
    const seen = new Set();
    for (let n = 200; n <= 3800; n += 100) {
      const e = exam([q({ q: noise(n, "q"), a: noise(n, "a") })]);
      const page = missed(e, { userAgent: ANDROID });
      const url = linkOf(page, "Muistutus Google-kalenteriin");
      expect(url.href.length).toBeLessThanOrEqual(6000);
      const linked = url.searchParams.get("details").includes("https://");
      expect(page.text.includes("liian pitkä Google-kalenteriin")).toBe(!linked);
      seen.add(linked);
    }
    expect(seen).toEqual(new Set([true, false]));
  });

  it("keeps a hostile title inside the event's name", () => {
    const page = missed(exam([q()], { t: "A&details=evil&add=x@evil.test#\ud800\r\n" }), { userAgent: ANDROID });
    const url = linkOf(page, "Muistutus Google-kalenteriin");
    expect([...url.searchParams.keys()]).toEqual(["action", "text", "dates", "ctz", "details"]);
    expect(url.hash).toBe("");
    expect(url.searchParams.get("text")).toContain("&details=evil&add=x@evil.test#\ufffd");
  });

  it("puts no folder path in the event made from a file on disk", () => {
    const page = openPage({ inlined: inline(one), protocol: "file:", userAgent: ANDROID });
    page.press("Tarkista vastaukset");
    page.press("Tarkista silti");
    expect(linkOf(page, "Muistutus Google-kalenteriin").searchParams.get("details")).toBe("Avaa sama sivu uudelleen ja valitse Avaa kertaus nyt.");
    expect(page.text).not.toContain("liian pitkä");
  });

  it("asks to leave WeChat before any answer is typed, and only there", () => {
    expect(openPage({ hash: link(FI), userAgent: `${ANDROID} MicroMessenger/8.0.60` }).text).toMatch(/^Olet WeChatissa/);
    expect(openPage({ hash: link(SV), userAgent: `${IPHONE} MicroMessenger/8.0.60` }).text).toMatch(/^Du är i WeChat/);
    expect(openPage({ hash: link(FI), userAgent: ANDROID }).text).not.toContain("WeChat");
  });
});

describe("languages", () => {
  it("is all Swedish for a Swedish school, with the adult note in the parent's language", () => {
    const page = openPage({ hash: link(SV) });
    expect(page.document.documentElement.lang).toBe("sv");
    expect(page.text).toContain("Maxpoäng: 6");
    expect(page.text).toContain("Kom ihåg från förra gången");
    page.answer(1, "vattnet avdunstar");
    page.answer(2, "regn, snö");
    page.answer(3, "solen");
    page.press("Kontrollera svaren");
    expect(page.text).toContain("Uppgift 4 är fortfarande tom.");
    page.press("Kontrollera ändå");
    page.press("+");
    page.press("✗ Inte än", 2);
    const note = [...page.app.all()].find((n) => n.tag === "details");
    expect(note.textContent).toBe("För en vuxenOne point for each correct item");
    expect(note.nodes[1].attrs.lang).toBe("en");
    page.press("Påminnelse i kalendern");
    expect(page.text + page.blobs[0]).not.toMatch(/tehtäv|piste|vasta|kertaa |Oikein|Tulos|Muistutus|Avaa/i);
  });

  const MORE = ["en", "de", "fr", "es", "it", "pt", "nl", "pl"];

  it("has every string in every language", () => {
    const src = readFileSync(new URL("../../../skill/finland-homework-coach/assets/koe-page.html", import.meta.url), "utf8");
    const code = src.slice(src.indexOf("var TEXT = {") + 11, src.indexOf("\n  };", src.indexOf("var TEXT = {")) + 4);
    const TEXT = new Function(`return ${code.replace(/;$/, "")}`)();
    expect(Object.keys(TEXT)).toEqual(["fi", "sv", ...MORE]);
    const shape = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !/^broken/.test(k)).sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => [k, Array.isArray(v) ? v.length : typeof v === "function" ? `f${v.length}` : v && typeof v === "object" ? shape(v) : typeof v]));
    for (const l of ["sv", ...MORE]) expect(shape(TEXT[l]), l).toEqual(shape(TEXT.fi));
    for (const l of MORE) {
      // the whole way through practice and an exam, in one language, with nothing Finnish or Swedish left
      const T = { ...TEXT[l], ...TEXT[l].practice };
      const page = openPage({ hash: link({ m: 1, s: l, l: "zh", x: { q: "??", a: "!!" }, p: [q({ q: "1 + 1", a: "2", h: "..." }), q({ q: "2 + 2", a: "4", h: "..." })] }) });
      expect(page.document.documentElement.lang).toBe(l);
      page.answer(1, "2"); page.answer(2, "5");
      page.press(T.check);
      expect(page.text, l).toContain(T.clueIntro);
      page.answer(2, "4");
      page.press(T.checkAgain);
      expect(page.text, l).toContain(T.withClue);
      page.press(T.teachShow);
      expect(page.text, l).toContain(T.allRight);
      const koe = openPage({ hash: link({ s: l, l: "zh", p: [q({ q: "3 + 3", a: "6" }), q({ q: "4 + 4", a: "8" })] }), now: Date.UTC(2026, 11, 30, 12) });
      koe.answer(1, "6"); koe.answer(2, "x");
      koe.press(TEXT[l].check);
      koe.press(TEXT[l].notYet, 1);
      koe.press(TEXT[l].remind);
      expect(koe.blobs[0], l).toMatch(/DTSTART:2026\d{4}T183000|DTSTART:2027\d{4}T183000/);
      expect(koe.blobs[0], l).not.toContain("Helsinki");
      expect(page.text + koe.text, l).not.toMatch(/tehtäv|vastaus|Oikein|Uppgift|Kontrollera svaren|undefined|NaN/);
    }
  });

  it("falls back to the browser's language, then English, for homework in a language it has no words in", () => {
    const uk = { m: 1, s: "uk", l: "zh", p: [q({ q: "Скільки буде 5 + 5?", a: "десять" })] };
    expect(openPage({ hash: link(uk) }).text).toContain("Check");
    const german = openPage({ hash: link(uk), languages: ["ru-RU", "de-AT", "en"] });
    expect(german.document.documentElement.lang).toBe("de");
    for (const s of ["__proto__", "constructor", "<b>", 5, null]) expect(() => openPage({ hash: link({ ...uk, s }) }).text).not.toThrow();
    // only an exact match is suggested as right there
    const page = openPage({ hash: link({ s: "uk", p: [q({ a: "вода; пара", p: 2 })] }) });
    page.answer(1, "не вода; пара");
    page.press(page.byText("Check my answers").length ? "Check my answers" : [...page.app.all()].find((n) => n.attrs.type === "submit").textContent);
    expect(page.app.textContent).not.toMatch(/2 \/ 2/);
  });

  it("does not take a negated answer for right in the new languages, nor an everyday word for a negation", () => {
    const ok = (s, a, answer) => {
      const page = openPage({ hash: link({ s, p: [q({ q: "?", a, p: 2 }), q()] }) });
      page.answer(1, answer); page.answer(2, "x");
      [...page.app.all()].find((n) => n.tag === "form").fire("submit");
      return Object.keys(JSON.parse([...page.storage.values()].at(-1)).suggested).includes("0");
    };
    expect(ok("en", "rain; snow", "rain and snow")).toBe(true);
    for (const a of ["rain and not snow", "it can't rain; snow", "no rain; snow"]) expect(ok("en", "rain; snow", a), a).toBe(false);
    expect(ok("fr", "pluie; neige", "pluie et neige")).toBe(true);
    expect(ok("fr", "pluie; neige", "pas pluie et neige")).toBe(false);
    expect(ok("de", "Regen; Schnee", "Regen und Schnee")).toBe(true);
    expect(ok("de", "Regen; Schnee", "kein Regen, Schnee")).toBe(false);
    expect(ok("es", "lluvia; nieve", "lluvia y nieve")).toBe(true);
    expect(ok("en", "happy; kind", "unhappy, kind")).toBe(false);
  });
});

describe("everyday practice", () => {
  const practice = (over = {}) => ({
    m: 1, s: "fi", l: "en",
    p: [q({ q: "Paljonko on jäljellä?", a: "18 euroa", c: "18; 18 €" }), q({ q: "Montako sivua viikossa?", a: "84 sivua", c: "84" }), q({ q: "Tee uudelleen vihkoon: kirja s.68 T.1", a: undefined }), q({ q: "Luettele kolme.", a: "sade; lumi; rae" })],
    ...over,
  });

  it("has no points and no exam words, before or after the check", () => {
    const page = openPage({ hash: link(practice()) });
    expect(page.text).toContain("4 tehtävää");
    const after = checked(practice(), ["18 €", "12", "tehty", "sade, lumi"]);
    for (const text of [page.text, after.text]) expect(text).not.toMatch(/piste|koe|Koe/);
    expect(after.text).toContain("Tarkista kirjasta tai opettajan korjauksista.");
    const sv = openPage({ hash: link(practice({ s: "sv" })) });
    sv.answer(1, "18"); sv.answer(2, "12"); sv.answer(3, "klart"); sv.answer(4, "sade, lumi");
    expect(sv.text).toContain("4 uppgifter");
    sv.press("Kontrollera svaren");
    expect(sv.text).toContain("Kontrollera i boken eller i lärarens rättning.");
    expect(after.text).toContain("Löytyi 2. Vertaa itse");
    expect(sv.text).toContain("Hittade 2. Jämför själv");
    expect(sv.text).not.toMatch(/poäng|prov/i);
  });

  it("recognises a number without the unit through accept", () => {
    const page = checked(practice(), ["18", "84 sivua", "", ""]);
    expect(hint(page, 1)).toContain("näyttää oikealta");
    expect(hint(page, 2)).toContain("näyttää oikealta");
  });
});

describe("hints and the closing explanation in everyday practice", () => {
  const TEACH = { q: "Mistä tiedät, että lasketaan miinuslasku?", a: "Sana jäljellä kertoo sen." };
  const HINT = "Onko rahaa enemmän vai vähemmän?";
  const practice = (over = {}) => ({
    m: 1, s: "fi", l: "zh", x: TEACH,
    p: [q({ q: "Paljonko rahaa on jäljellä?", a: "18 euroa", c: "18", h: HINT }),
      q({ q: "Montako on yhteensä?", a: "23", h: "Tuleeko lisää?" }),
      q({ q: "Miksi? Perustele.", a: "Koska on kylmä." })],
    ...over,
  });
  const start = (e, answers, options) => {
    const page = openPage({ hash: link(e), ...options });
    answers.forEach((a, i) => page.answer(i + 1, a));
    page.press(e.s === "sv" ? "Kontrollera svaren" : "Tarkista vastaukset");
    return page;
  };

  it("shows neither hints nor the explanation before the first check", () => {
    const page = openPage({ hash: link(practice()) });
    for (const t of [HINT, TEACH.q, TEACH.a]) expect(page.text).not.toContain(t);
  });

  it("gives a hint and one more try, without any model answer, then the answers", () => {
    const page = start(practice(), ["42", "23", "En tiedä"]);
    expect(page.question(1).textContent).toContain(HINT);
    expect(page.question(2).textContent).toContain("✓ Oikein");
    expect(page.question(2).textContent).not.toContain("Tuleeko lisää?");
    for (const t of ["18", "Koska on kylmä", "Mallivastaus:", "Ei vielä", TEACH.q]) expect(page.text).not.toContain(t);
    expect(page.byText("Tarkista vastaukset")).toHaveLength(0);
    page.answer(1, "18 euroa");
    page.press("Tarkista uudestaan");
    expect(hint(page, 1)).toContain("vihjeen avulla");
    expect(hint(page, 2)).not.toContain("vihjeen avulla");
    expect(page.question(3).textContent).toContain("Koska on kylmä.");
    expect(page.text).not.toContain(HINT);
  });

  it("goes straight to the answers when nothing needs a hint", () => {
    expect(start(practice(), ["18", "23", "En tiedä"]).question(3).textContent).toContain("Koska on kylmä.");
  });

  it("hints at a blank answer too, and asks about blanks only once", () => {
    const page = start(practice(), ["", "23", "x"]);
    page.press("Tarkista silti");
    expect(page.question(1).textContent).toContain(HINT);
    page.press("Tarkista uudestaan");
    expect(page.byText("Tarkista silti")).toHaveLength(0);
    expect(page.question(1).textContent).toContain("18 euroa");
  });

  it("does not praise an answer that stayed the same, nor mark it right by itself", () => {
    const page = start(practice(), ["42", "23", "x"]);
    page.press("Tarkista uudestaan");
    expect(page.question(1).textContent).not.toContain("vihjeen avulla");
    expect(page.question(1).textContent).toContain("Merkitse itse");
  });

  it("keeps the step and the answers when the page is opened again, and starts over clean", () => {
    const storage = new Map();
    start(practice(), ["42", "23", "x"], { storage });
    const again = openPage({ hash: link(practice()), storage });
    expect(again.question(1).textContent).toContain(HINT);
    again.press("Aloita alusta");
    again.press("Kyllä, aloita alusta");
    expect(again.text).not.toContain(HINT);
    expect(again.byText("Tarkista vastaukset")).toHaveLength(1);
  });

  it("says nothing about a corrected answer until the second check, also after a reload", () => {
    const storage = new Map();
    start(practice(), ["42", "23", "x"], { storage }).answer(1, "18");
    const again = openPage({ hash: link(practice()), storage });
    expect(again.question(1).textContent).toContain(HINT);
    expect(again.question(1).textContent).not.toContain("Oikein");
    expect(again.question(2).textContent).toContain("✓ Oikein");
  });

  it("ends with the child explaining, with the model only when asked for, and never counts it", () => {
    const storage = new Map();
    const page = start(practice(), ["18", "23", "x"], { storage });
    expect(page.text).toContain(TEACH.q);
    expect(page.text).not.toContain(TEACH.a);
    expect(page.text).toContain("3 tehtävää");
    page.press("Näytä malliselitys");
    expect(page.text).toContain(TEACH.a);
    expect(page.byText("Näytä malliselitys")).toHaveLength(0);
    expect(openPage({ hash: link(practice()), storage }).text).toContain(TEACH.a);
  });

  it("works in the review three days later", () => {
    const page = start(practice({ p: practice().p.slice(0, 2) }), ["42", "23"]);
    page.press("Tarkista uudestaan");
    page.press("✗ Ei vielä");
    page.go(missedOf(page));
    expect(page.text).not.toContain(HINT);
    page.answer(1, "41");
    page.press("Tarkista vastaukset");
    expect(page.question(1).textContent).toContain(HINT);
  });

  it("keeps mock exams, old links and odd data as before", () => {
    const koe = practice({ m: undefined });
    const page = start(koe, ["42", "23", "x"]);
    for (const t of [HINT, TEACH.q]) expect(page.text).not.toContain(t);
    expect(page.question(1).textContent).toContain("18 euroa");
    for (const x of [undefined, null, 5, "x", {}, { q: "a" }, { q: 1, a: 2 }, []]) {
      const odd = start(practice({ x, p: [q({ h: { a: 1 } })] }), ["väärin"]);
      expect(odd.question(1).textContent).toContain("Mallivastaus");
      expect(odd.text).not.toContain("opettaja");
    }
  });

  it("keeps hostile hints and explanations as text", () => {
    const bad = '<img src=x onerror=alert(1)><script>x</script>';
    const page = start(practice({ x: { q: bad, a: bad }, p: [q({ h: bad })] }), ["väärin"]);
    expect(page.text).toContain(bad);
    page.press("Tarkista uudestaan");
    page.press("Näytä malliselitys");
    expect(page.tags().has("img")).toBe(false);
    expect(page.tags().has("script")).toBe(false);
  });

  it("is all Swedish for a Swedish school", () => {
    const page = start(practice({ s: "sv" }), ["42", "23", "x"]);
    expect(page.text).toContain("Fundera en stund till");
    page.press("Kontrollera igen");
    expect(page.text).toContain("Nu är det du som är läraren");
    page.press("Visa ett exempel");
    expect(page.text).toContain("Lär ut det här");
  });
});
